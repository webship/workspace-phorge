/**
 * Phorge, as a provider of the tracker family (@webship.co/workspace-tracker): the tasks of a Phorge project, over its
 * Conduit API (/api/<method>) as a person, with that person's Conduit API token in the request's body, in a file only
 * this user reads, never on a command line. The builder's tool makes the token with Phorge's own code in the web
 * container (--connect <login>); on your own Phorge, Settings → Conduit API Tokens.
 *
 * A scope is a project, by its name ("Webship site"); an item is a task, by its name on the whole site ("T12", as
 * Phorge writes it; "12" is read as T12 too).
 *
 * Reads: the open tasks of the project (open by Phorge's own statuses), mine (assigned to the account), assigned to
 * someone, and a search; one task with its comments. A task's state is its status (Open, Resolved, Wontfix, Invalid,
 * Spite by default), and its column on the project's workboard, when it has one, is said beside it. Phorge's projects
 * have no sprint here: no iteration view.
 *
 * Each author's standing is theirs in the task's projects: an administrator of the site is an owner, a member of one of
 * the task's projects a member; anyone else (an account the projects do not have, who may be anyone with an account) is
 * outside, so the base keeps their tasks analyze-only unless a person confirms by name. Each comment's author is read on
 * their own. The last editor is the author of the task's newest comment who is not its author.
 *
 * Writes, which the base offers only with writes on, each after a person's click: a comment, a status, project tags as
 * labels, an assignee, and a new task. Phorge keeps Remarkup: what is written is kept as it is written. Phorge is not a
 * forge here: the pull request of the work is opened from the project's forge menu. A Conduit API token is "api-" and
 * 28 letters and digits; the base refuses that shape, and the provider's own token, in whatever is about to be posted.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PluginApi } from '@webship.co/workspace-plugin-api';
import type { Person, TrackerItem, TrackerItemFull, TrackerProvider, TrackerScope, WriteResult } from '@webship.co/workspace-tracker';

/** A task: its number, with or without its "T". */
export const ITEM_RE = /^[Tt]?([1-9][0-9]{0,9})$/;
/** A project's name, as a scope. */
const NAME_RE = /^[^\u0000-\u001f\u007f]{1,128}$/;
/** What a Conduit API token looks like: "api-" and 28 letters and digits. */
export const TOKEN_RE = /(?<![A-Za-z0-9-])api-[a-z0-9]{28}(?![A-Za-z0-9])/;
/** How long the account, a project, its members and the statuses are kept before they are asked again. */
const KEEP_MS = 5 * 60 * 1000;

const configured = (v: unknown) => { const s = String(v == null ? '' : v).trim(); return s && s !== 'CHANGE_ME' ? s : ''; };

/** A status of Phorge's: its key, its name, and whether it closes a task. */
export interface Status { value: string; name: string; closed: boolean }

/** A person: the name they are shown by (their real name, else their username), their username, an administrator? */
export interface Member { name: string; username: string; admin: boolean }

/** A person's standing for a task: an administrator is an owner; a member of one of its projects a member; else outside. */
export function standingOf(person: Member | undefined, phid: string, members: Set<string>): Person['association'] {
  if (!person) return 'unknown';
  if (person.admin) return 'owner';
  return members.has(phid) ? 'member' : 'outside';
}

/** How a status reads: a closing status is done; open is open; any other open status (one a site adds) work going on. */
export function stateClassOf(status: Status | undefined): TrackerItem['stateClass'] {
  if (!status) return undefined;
  if (status.closed) return 'done';
  return status.value === 'open' ? 'open' : 'doing';
}

/** A time of Conduit (seconds since 1970), as UTC ISO time. */
export function isoOf(when: unknown): string | undefined {
  const n = Number(when);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString().replace(/\.000Z$/, 'Z') : undefined;
}

/** What an answer of Conduit says went wrong, in one line. */
export function saidOf(data: any): string {
  if (!data || typeof data !== 'object' || !data.error_code) return '';
  return [String(data.error_code), typeof data.error_info === 'string' ? data.error_info : ''].filter(Boolean).join(': ').slice(0, 300);
}

/** The newest comment of a task that is not its author's: who last worked on it, as far as its comments say. */
export function lastCommentAuthorOf(task: any, comments: any[]): string | null {
  const author = String(task && task.fields && task.fields.authorPHID || '');
  const newest = (comments || []).slice().sort((a, b) => Number(b.dateCreated || 0) - Number(a.dateCreated || 0))
    .find((c) => c && c.authorPHID && String(c.authorPHID) !== author);
  return newest ? String(newest.authorPHID) : null;
}

/** The column a task has on the board of a project, as Conduit's columns attachment gives it, or ''. */
export function columnOf(task: any, projectPHID: string): string {
  const boards = task && task.attachments && task.attachments.columns && task.attachments.columns.boards;
  const board = boards && boards[projectPHID];
  const columns = board && Array.isArray(board.columns) ? board.columns : [];
  return columns.length ? String(columns[0].name || '') : '';
}

export function phorgeTracker(api: PluginApi): TrackerProvider {
  const lib = api.lib;
  const settings = () => api.settings.read() || {};
  const base = () => configured(settings().url).replace(/\/+$/, '');
  const username = () => configured(settings().username);
  const token = () => configured(settings().token);

  // Who is asking: the site, the account and its token, so that what is kept follows a change of any of them.
  const asker = () => crypto.createHash('sha1').update(`${base()}\n${username()}\n${token()}`).digest('hex').slice(0, 12);

  /** One call of Conduit: the token in the request's body, in a file only this user reads, removed after. */
  async function conduit(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-phorge-'));
    try {
      const b = path.join(dir, 'body');
      const body = new URLSearchParams({ params: JSON.stringify({ ...params, __conduit__: { token: token() } }), output: 'json', __conduit__: '1' });
      fs.writeFileSync(b, body.toString(), { mode: 0o600 });
      const args = ['-sS', '-m', '30', '-X', 'POST', '-w', '\n%{http_code}', '-H', 'Content-Type: application/x-www-form-urlencoded', '--data-binary', `@${b}`, `${base()}/api/${method}`];
      const r = await lib.run('curl', args, process.env.HOME || '/', { timeoutMs: 40 * 1000, env: process.env });
      const out = String(r.stdout || '');
      const at = out.lastIndexOf('\n');
      const status = Number(out.slice(at + 1)) || 0;
      if (!status) throw new Error(lib.cliError(String(r.stderr || 'curl did not answer')));
      let data: any = null;
      try { data = JSON.parse(at >= 0 ? out.slice(0, at) : out); } catch (_) { data = null; }
      if (status < 200 || status >= 300 || data === null) throw new Error(`Phorge answered ${status} to ${method}`);
      if (data.error_code === 'ERR-INVALID-AUTH' || data.error_code === 'ERR-INVALID-SESSION') {
        throw new Error(`Phorge refused the token (${data.error_code}): connect again with the site's tool (--connect <login>)`);
      }
      if (data.error_code) throw new Error(`Phorge refused ${method}: ${saidOf(data)}`);
      return data.result;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // What is kept for five minutes: the token's own account, a project and its members, the people seen, the statuses.
  const kept = new Map<string, { at: number; value: unknown }>();
  async function keep<T>(what: string, make: () => Promise<T>): Promise<T> {
    const key = `${asker()}:${what}`;
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as T;
    const value = await make();
    kept.set(key, { at: Date.now(), value });
    return value;
  }

  const me = () => keep('me', async () => {
    const u = await conduit('user.whoami');
    return { phid: String(u && u.phid || ''), username: String(u && u.userName || ''), name: String(u && (u.realName || u.userName) || '') };
  });
  const statuses = () => keep('statuses', async () => {
    const data = await conduit('maniphest.status.search');
    return (Array.isArray(data && data.data) ? data.data : []).map((s: any) => ({ value: String(s.value), name: String(s.name), closed: !!s.closed })) as Status[];
  });
  async function projectOf(scope: TrackerScope): Promise<{ phid: string; name: string; id: string; members: Set<string> }> {
    return keep(`project:${scope.id}`, async () => {
      const data = await conduit('project.search', { constraints: { name: scope.id }, attachments: { members: true } });
      const hit = (Array.isArray(data && data.data) ? data.data : []).find((p: any) => String(p.fields && p.fields.name) === scope.id);
      if (!hit) throw new Error(`no project "${scope.id}" the account of the token can see`);
      const members = new Set<string>((hit.attachments && hit.attachments.members && hit.attachments.members.members || []).map((m: any) => String(m.phid)));
      return { phid: String(hit.phid), name: String(hit.fields.name), id: String(hit.id), members };
    });
  }
  /** People by their PHIDs: their names, usernames and whether they are administrators. */
  async function peopleOf(phids: string[]): Promise<Map<string, Member>> {
    const wanted = [...new Set(phids.filter(Boolean))];
    const out = new Map<string, Member>();
    const missing: string[] = [];
    for (const phid of wanted) {
      const hit = kept.get(`${asker()}:person:${phid}`);
      if (hit && Date.now() - hit.at < KEEP_MS) out.set(phid, hit.value as Member); else missing.push(phid);
    }
    if (missing.length) {
      const data = await conduit('user.search', { constraints: { phids: missing } });
      for (const u of (Array.isArray(data && data.data) ? data.data : [])) {
        const m: Member = { name: String(u.fields.realName || u.fields.username), username: String(u.fields.username), admin: (u.fields.roles || []).includes('admin') };
        out.set(String(u.phid), m);
        kept.set(`${asker()}:person:${u.phid}`, { at: Date.now(), value: m });
      }
    }
    return out;
  }
  async function personOf(phid: string, members: Set<string>): Promise<Person> {
    if (!phid) return { name: 'unknown', association: 'unknown' };
    const people = await peopleOf([phid]);
    const p = people.get(phid);
    return { name: p ? p.name : phid, association: standingOf(p, phid, members) };
  }

  const taskUrl = (id: string) => `${base()}/T${String(id).replace(/^[Tt]/, '')}`;
  const failed = (e: unknown): WriteResult => ({ ok: false, error: String((e as Error).message || e) });

  /** A task of the API as the base reads an item, with its status and its column on the scope's board. */
  async function itemOf(t: any, scope: TrackerScope, project: { phid: string }): Promise<TrackerItem> {
    const all = await statuses();
    const status = all.find((s) => s.value === String(t.fields.status && t.fields.status.value)) || { value: String(t.fields.status && t.fields.status.value || ''), name: String(t.fields.status && t.fields.status.name || ''), closed: false };
    const owner = t.fields.ownerPHID ? (await peopleOf([String(t.fields.ownerPHID)])).get(String(t.fields.ownerPHID)) : undefined;
    const projects = t.attachments && t.attachments.projects && Array.isArray(t.attachments.projects.projectPHIDs) ? t.attachments.projects.projectPHIDs : [];
    const names = projects.length ? await projectNames(projects) : [];
    const column = columnOf(t, project.phid);
    return {
      id: `T${t.id}`,
      title: String(t.fields.name || ''),
      url: taskUrl(String(t.id)),
      state: status.name,
      stateClass: stateClassOf(status),
      assignees: owner ? [owner.name] : [],
      labels: names.filter((n) => n !== scope.id).sort(),
      ...(column ? { column } : {}),
      updated: isoOf(t.fields.dateModified),
    };
  }
  async function projectNames(phids: string[]): Promise<string[]> {
    return keep(`projectnames:${[...phids].sort().join(',')}`, async () => {
      const data = await conduit('project.search', { constraints: { phids } });
      return (Array.isArray(data && data.data) ? data.data : []).map((p: any) => String(p.fields.name));
    });
  }

  /** The tasks of the project Phorge lists (the newest updated first), those not closed, kept by a test. */
  async function listOf(scope: TrackerScope, constraints: Record<string, unknown>, keepIt: (t: any) => boolean, limit: number): Promise<TrackerItem[]> {
    const project = await projectOf(scope);
    const open = (await statuses()).filter((s) => !s.closed).map((s) => s.value);
    const data = await conduit('maniphest.search', {
      constraints: { projects: [project.phid], statuses: open, ...constraints },
      attachments: { projects: true, columns: true },
      order: 'updated',
      limit: Math.min(100, limit * 4 + 20),
    });
    const tasks = (Array.isArray(data && data.data) ? data.data : []).filter(keepIt).slice(0, limit);
    const out: TrackerItem[] = [];
    for (const t of tasks) out.push(await itemOf(t, scope, project));
    return out;
  }

  /** The task behind an id of the scope (one of its projects), as the API gives it. */
  async function taskIn(scope: TrackerScope, id: string): Promise<any> {
    const m = ITEM_RE.exec(String(id || '').trim());
    if (!m) throw new Error(`not a task: ${id}`);
    const project = await projectOf(scope);
    const data = await conduit('maniphest.search', { constraints: { ids: [Number(m[1])] }, attachments: { projects: true, columns: true, subscribers: true } });
    const t = Array.isArray(data && data.data) ? data.data[0] : null;
    if (!t) throw new Error(`T${m[1]} is not a task the account can see`);
    const projects = t.attachments && t.attachments.projects && t.attachments.projects.projectPHIDs || [];
    if (!projects.includes(project.phid)) throw new Error(`T${m[1]} is not a task of ${scope.id}`);
    return t;
  }

  async function write(method: string, params: Record<string, unknown>, url: string): Promise<WriteResult & { result?: any }> {
    try { return { ok: true, error: '', url, result: await conduit(method, params) }; } catch (e) { return failed(e); }
  }

  return {
    id: api.name,
    title: 'Phorge',
    label: 'PHORGE',
    noun: { one: 'task', many: 'tasks' },
    capabilities: {
      views: ['open', 'mine', 'assigned', 'query'],
      comment: true, worklog: false, transition: true, labels: true, assign: true, create: true,
      request: 'none',
    },
    idPattern: ITEM_RE,
    tokenVariables: ['PHORGE_TOKEN', 'CONDUIT_TOKEN'],
    secret: () => token(),
    tokenShapes: [['a Conduit API token', TOKEN_RE]],
    ready: () => (!base() ? `no Phorge address in ${api.settings.file} (url)`
      : !token() ? `no Conduit API token in ${api.settings.file} (token)` : ''),
    // A workspace project has no Phorge project of its own: it remembers one, or the default is used.
    scopeOf: () => null,
    parseScope: (text) => {
      const t = String(text || '').trim();
      return NAME_RE.test(t) && base() ? { id: t, name: t, web: `${base()}/project/` } : null;
    },
    urlOf: (_scope, id) => taskUrl(String(id)),
    account: async () => { try { return (await me()).name; } catch (_) { return ''; } },
    // The projects the token's account can see.
    scopes: async () => {
      const data = await conduit('project.search', { limit: 100 });
      return (Array.isArray(data && data.data) ? data.data : []).filter((p: any) => NAME_RE.test(String(p.fields && p.fields.name)))
        .map((p: any) => ({ id: String(p.fields.name), name: String(p.fields.name), web: `${base()}/project/view/${p.id}/` }));
    },

    list: async (scope, q) => {
      const limit = Math.max(1, Math.min(q.limit, 100));
      if (q.view === 'mine') return listOf(scope, { assigned: [(await me()).phid] }, () => true, limit);
      if (q.view === 'assigned') {
        if (!q.who) return [];
        const w = q.who.trim();
        let phid = '';
        if (w.toLowerCase() === 'me') phid = (await me()).phid;
        else {
          const data = await conduit('user.search', { constraints: { usernames: [w.replace(/^@/, '')] } });
          const u = Array.isArray(data && data.data) ? data.data[0] : null;
          if (u) phid = String(u.phid);
          else {
            const project = await projectOf(scope);
            const people = await peopleOf([...project.members]);
            const found = [...people.entries()].find(([, p]) => p.name.toLowerCase() === w.toLowerCase());
            phid = found ? found[0] : '';
          }
        }
        if (!phid) throw new Error(`${q.who} is not someone ${scope.id} has`);
        return listOf(scope, { assigned: [phid] }, () => true, limit);
      }
      if (q.view === 'query') {
        const words = String(q.text || '').trim().toLowerCase();
        return listOf(scope, {}, (t) => `${t.fields.name || ''}\n${t.fields.description && t.fields.description.raw || ''}`.toLowerCase().includes(words), limit);
      }
      return listOf(scope, {}, () => true, limit);
    },

    get: async (scope, id) => {
      const t = await taskIn(scope, id);
      const project = await projectOf(scope);
      const members = new Set<string>(project.members);
      const xs = await conduit('transaction.search', { objectIdentifier: String(t.phid), limit: 100 });
      const comments = (Array.isArray(xs && xs.data) ? xs.data : []).filter((x: any) => x.type === 'comment' && Array.isArray(x.comments) && x.comments.length)
        .map((x: any) => ({ authorPHID: String(x.authorPHID || ''), dateCreated: x.dateCreated, body: String(x.comments[0].content && x.comments[0].content.raw || '').trim() }))
        .filter((c: any) => c.body);
      const author = await personOf(String(t.fields.authorPHID || ''), members);
      const last = lastCommentAuthorOf(t, comments);
      const lastEditor = last ? await personOf(last, members) : undefined;
      const read = [];
      for (const c of comments.slice().sort((a: any, b: any) => Number(a.dateCreated || 0) - Number(b.dateCreated || 0))) {
        read.push({ author: await personOf(c.authorPHID, members), body: c.body, at: isoOf(c.dateCreated) || '' });
      }
      const full: TrackerItemFull = {
        ...(await itemOf(t, scope, project)),
        body: String(t.fields.description && t.fields.description.raw || ''),
        author,
        ...(lastEditor ? { lastEditor } : {}),
        comments: read,
      };
      return full;
    },

    comment: async (scope, id, markdown) => {
      try {
        const t = await taskIn(scope, id);
        return await write('maniphest.edit', { objectIdentifier: String(t.phid), transactions: [{ type: 'comment', value: String(markdown || '') }] }, taskUrl(String(t.id)));
      } catch (e) { return failed(e); }
    },
    transitions: async (scope, id) => {
      const t = await taskIn(scope, id);
      const now = String(t.fields.status && t.fields.status.value || '');
      return (await statuses()).filter((s) => s.value !== now).map((s) => ({ id: `status:${s.value}`, name: s.name }));
    },
    transition: async (scope, id, to) => {
      try {
        const t = await taskIn(scope, id);
        const m = /^status:([a-z]+)$/.exec(String(to));
        if (!m || !(await statuses()).some((s) => s.value === m[1])) return { ok: false, error: `not a status of Phorge: ${to}` };
        return await write('maniphest.edit', { objectIdentifier: String(t.phid), transactions: [{ type: 'status', value: m[1] }] }, taskUrl(String(t.id)));
      } catch (e) { return failed(e); }
    },
    labels: async (scope, id, add, remove) => {
      try {
        const t = await taskIn(scope, id);
        const url = taskUrl(String(t.id));
        const named = async (names: string[]) => {
          const phids: string[] = [];
          for (const name of names.map((n) => n.trim()).filter(Boolean)) {
            if (name === scope.id) throw new Error(`${name} is the task's own project: it stays`);
            const data = await conduit('project.search', { constraints: { name } });
            const hit = (Array.isArray(data && data.data) ? data.data : []).find((p: any) => String(p.fields.name).toLowerCase() === name.toLowerCase());
            if (!hit) throw new Error(`no project tag "${name}" the account can see (Phorge's tags are its projects)`);
            phids.push(String(hit.phid));
          }
          return phids;
        };
        const transactions = [];
        const plus = await named(add);
        const minus = await named(remove);
        if (plus.length) transactions.push({ type: 'projects.add', value: plus });
        if (minus.length) transactions.push({ type: 'projects.remove', value: minus });
        if (!transactions.length) return { ok: true, error: '', url };
        return await write('maniphest.edit', { objectIdentifier: String(t.phid), transactions }, url);
      } catch (e) { return failed(e); }
    },
    assign: async (scope, id, who) => {
      try {
        const t = await taskIn(scope, id);
        const w = who.trim();
        let phid = '';
        if (w.toLowerCase() === 'me') phid = (await me()).phid;
        else {
          const data = await conduit('user.search', { constraints: { usernames: [w.replace(/^@/, '')] } });
          const u = Array.isArray(data && data.data) ? data.data[0] : null;
          if (!u) throw new Error(`${who} is not an account of the site`);
          phid = String(u.phid);
        }
        return await write('maniphest.edit', { objectIdentifier: String(t.phid), transactions: [{ type: 'owner', value: phid }] }, taskUrl(String(t.id)));
      } catch (e) { return failed(e); }
    },
    create: async (scope, item) => {
      try {
        const project = await projectOf(scope);
        const r = await write('maniphest.edit', {
          transactions: [
            { type: 'title', value: String(item.title || '') },
            { type: 'description', value: String(item.body || '') },
            { type: 'projects.set', value: [project.phid] },
          ],
        }, '');
        if (!r.ok) return r;
        const tid = r.result && r.result.object && r.result.object.id ? String(r.result.object.id) : '';
        return tid ? { ok: true, error: '', url: taskUrl(tid), id: `T${tid}` } : { ok: false, error: 'Phorge made no task (its answer had no task number)' };
      } catch (e) { return failed(e); }
    },
  };
}
