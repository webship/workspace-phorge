import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';

import { columnOf, isoOf, ITEM_RE, lastCommentAuthorOf, phorgeTracker, saidOf, standingOf, stateClassOf, TOKEN_RE } from '../src/lib/tracker';

// Recorded from a Phorge 2026.27 site the plugin's builder made (--install --add-users --sample-content), read through
// its Conduit API as the account member (tools/ph-record-fixtures.py in the trackers round), the site's address made
// https://phorge.test. Webship site: owner and member are its members; reader and stranger are not; webmaster is the
// site's administrator. T1, T2 and T4 are open (T4 only the members see), T3 is resolved; T2 carries the tag
// Documentation.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const FIX = path.join(PKG, 'tests', 'fixtures', 'tracker');
const fixture = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, `${f}.json`), 'utf8'));
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

// "api-" and 28 letters and digits, as Phorge makes its Conduit API tokens.
const TOKEN = 'api-' + 'ab12'.repeat(7);
const SETTINGS = { url: 'https://phorge.test', username: 'member', token: TOKEN, default_scope: 'Webship site' };
const SCOPE = { id: 'Webship site', name: 'Webship site', web: 'https://phorge.test/project/' };

const USERS: any[] = fixture('users').result.data;
const PROJECTS: any[] = fixture('projects').result.data;
const TASKS: any[] = fixture('tasks').result.data;
const phidOf = (username: string) => String(USERS.find((u) => u.fields.username === username).phid);
const project = (name: string) => PROJECTS.find((p) => p.fields.name === name);
const WEBSHIP = project('Webship site');

/** What a curl call asked: its method of Conduit, its parameters, the token it carried, and the mode of its body file. */
function readCurl(args: string[]) {
  const data = args.indexOf('--data-binary');
  const file = args[data + 1].slice(1);
  const form = new URLSearchParams(fs.readFileSync(file, 'utf8'));
  const params = JSON.parse(String(form.get('params')));
  const token = params.__conduit__ && params.__conduit__.token;
  delete params.__conduit__;
  const url = args[args.length - 1];
  return { args, url, method: url.replace('https://phorge.test/api/', ''), params, token, mode: fs.statSync(file).mode & 0o777, form };
}
type Call = ReturnType<typeof readCurl>;
const result = (data: any[]) => ({ result: { data, cursor: { after: null, before: null, limit: 100 } }, error_code: null, error_info: null });

/** The answer the recorded site gives to a call of Conduit. */
function recorded(c: Call): unknown {
  const k = c.params.constraints || {};
  switch (c.method) {
    case 'user.whoami': return fixture('whoami');
    case 'maniphest.status.search': return fixture('statuses');
    case 'project.search': return result(PROJECTS.filter((p) => (!k.name || String(p.fields.name).toLowerCase().includes(String(k.name).toLowerCase()))
      && (!k.phids || k.phids.includes(p.phid))));
    case 'user.search': return result(USERS.filter((u) => (!k.phids || k.phids.includes(u.phid)) && (!k.usernames || k.usernames.includes(u.fields.username))));
    case 'maniphest.search': return result(TASKS.filter((t) => (!k.ids || k.ids.includes(t.id)) && (!k.statuses || k.statuses.includes(t.fields.status.value))
      && (!k.assigned || k.assigned.includes(t.fields.ownerPHID)) && (!k.projects || k.projects.every((p: string) => t.attachments.projects.projectPHIDs.includes(p))))
      .sort((a, b) => b.fields.dateModified - a.fields.dateModified));
    case 'transaction.search': {
      const t = TASKS.find((x) => x.phid === c.params.objectIdentifier);
      return t ? fixture(`transactions-T${t.id}`) : { result: null, error_code: 'ERR-CONDUIT-CORE', error_info: 'No such object.' };
    }
    case 'maniphest.edit': return { result: { object: { id: 9, phid: 'PHID-TASK-new' }, transactions: [] }, error_code: null, error_info: null };
    default: return { result: null, error_code: 'ERR-CONDUIT-CALL', error_info: `no method ${c.method}` };
  }
}

/** A provider over the recordings, with what each call asked. */
function provider(settings: Record<string, unknown> = SETTINGS, answer: (c: Call) => unknown = recorded, status = 200) {
  const calls: Call[] = [];
  const api: any = {
    name: 'phorge',
    settings: { read: () => settings, file: 'core/config/plugin.phorge.settings.yml' },
    lib: {
      run: async (cmd: string, args: string[]) => {
        assert.strictEqual(cmd, 'curl');
        const c = readCurl(args);
        calls.push(c);
        return { ok: true, code: 0, stdout: `${JSON.stringify(answer(c))}\n${status}`, stderr: '' };
      },
      cliError: (s: string) => s,
    },
  };
  return { p: phorgeTracker(api), calls };
}

test('standings, statuses, times, columns and names, as Phorge gives them', () => {
  const members = new Set<string>(WEBSHIP.attachments.members.members.map((m: any) => m.phid));
  const people = (name: string) => { const u = USERS.find((x) => x.fields.username === name); return { name: u.fields.realName, username: name, admin: u.fields.roles.includes('admin') }; };
  assert.strictEqual(standingOf(people('webmaster'), phidOf('webmaster'), members), 'owner', 'an administrator of the site');
  assert.strictEqual(standingOf(people('member'), phidOf('member'), members), 'member');
  assert.strictEqual(standingOf(people('owner'), phidOf('owner'), members), 'member', 'owner is a member of the project, no more');
  assert.strictEqual(standingOf(people('reader'), phidOf('reader'), members), 'outside');
  assert.strictEqual(standingOf(people('stranger'), phidOf('stranger'), members), 'outside');
  assert.strictEqual(standingOf(undefined, 'PHID-USER-x', members), 'unknown');
  const statuses = fixture('statuses').result.data;
  assert.deepStrictEqual(statuses.map((s: any) => [s.value, stateClassOf(s)]), [['open', 'open'], ['resolved', 'done'], ['wontfix', 'done'], ['invalid', 'done'], ['duplicate', 'done'], ['spite', 'done']]);
  assert.strictEqual(stateClassOf({ value: 'progress', name: 'In Progress', closed: false }), 'doing', 'an open status a site adds is work going on');
  assert.strictEqual(isoOf(1795000000), '2026-11-18T11:06:40Z');
  assert.strictEqual(isoOf(0), undefined);
  assert.strictEqual(saidOf({ error_code: 'ERR-CONDUIT-CORE', error_info: 'No such object.' }), 'ERR-CONDUIT-CORE: No such object.');
  assert.strictEqual(saidOf({ result: 1 }), '');
  const t1 = TASKS.find((t) => t.id === 1);
  assert.strictEqual(columnOf(t1, WEBSHIP.phid), 'In Progress');
  assert.strictEqual(columnOf(t1, 'PHID-PROJ-other'), '');
  assert.ok(ITEM_RE.test('T12') && ITEM_RE.test('12') && !ITEM_RE.test('T0') && !ITEM_RE.test('#12') && !ITEM_RE.test('D12'));
  assert.ok(TOKEN_RE.test(`token ${TOKEN} here`) && !TOKEN_RE.test('api-short') && !TOKEN_RE.test(`x${TOKEN}`));
});

test('the last editor is the author of the newest comment of the task that is not its author', () => {
  const comments = [{ authorPHID: 'PHID-A', dateCreated: 1 }, { authorPHID: 'PHID-B', dateCreated: 3 }, { authorPHID: 'PHID-A', dateCreated: 5 }];
  assert.strictEqual(lastCommentAuthorOf({ fields: { authorPHID: 'PHID-A' } }, comments), 'PHID-B');
  assert.strictEqual(lastCommentAuthorOf({ fields: { authorPHID: 'PHID-A' } }, [{ authorPHID: 'PHID-A', dateCreated: 1 }]), null);
});

test('the provider: ready, its scope, its capabilities, the address of a task and the shape of its token', async () => {
  assert.strictEqual(provider({}).p.ready(), 'no Phorge address in core/config/plugin.phorge.settings.yml (url)');
  assert.strictEqual(provider({ url: 'https://phorge.test', token: 'CHANGE_ME' }).p.ready(), 'no Conduit API token in core/config/plugin.phorge.settings.yml (token)');
  const { p, calls } = provider();
  assert.strictEqual(p.ready(), '');
  assert.deepStrictEqual(p.noun, { one: 'task', many: 'tasks' });
  assert.strictEqual(p.label, 'PHORGE');
  assert.deepStrictEqual(p.capabilities.views, ['open', 'mine', 'assigned', 'query']);
  assert.strictEqual(p.capabilities.worklog, false);
  assert.strictEqual(p.urlOf(SCOPE, 'T12'), 'https://phorge.test/T12');
  assert.strictEqual(p.urlOf(SCOPE, '12'), 'https://phorge.test/T12');
  assert.deepStrictEqual(p.parseScope(' Webship site '), SCOPE);
  assert.strictEqual(p.parseScope(''), null);
  assert.strictEqual(p.secret!(), TOKEN);
  assert.ok(p.tokenShapes!.some(([, re]) => re.test(`posted ${TOKEN}`)), 'a Conduit API token is refused in what is posted');
  assert.strictEqual(await p.account!(), 'Member Test');
  const scopes = await p.scopes!();
  assert.deepStrictEqual(scopes.map((s) => s.id).sort(), ['Documentation', 'Webship site']);
  // The token travels in the body of the request, in a file only this user reads, never on the command line.
  for (const c of calls) {
    assert.strictEqual(c.token, TOKEN);
    assert.strictEqual(c.mode, 0o600);
    assert.ok(!c.args.join(' ').includes(TOKEN), 'never on the command line');
  }
});

test('the views: open (by Phorge\'s own statuses), mine, assigned and a search; a task\'s state, its column and its tags', async () => {
  const { p, calls } = provider();
  const open = await p.list(SCOPE, { view: 'open', limit: 20 } as any);
  assert.deepStrictEqual(open.map((i) => i.id).sort(), ['T1', 'T2', 'T4'], 'member sees the task only the members see');
  const search = calls.find((c) => c.method === 'maniphest.search')!;
  assert.deepStrictEqual(search.params.constraints.projects, [WEBSHIP.phid]);
  assert.deepStrictEqual(search.params.constraints.statuses, ['open'], 'the statuses Phorge says are not closed');
  const t1 = open.find((i) => i.id === 'T1')!;
  assert.strictEqual(t1.title, 'The greeting script says Helo instead of Hello');
  assert.strictEqual(t1.url, 'https://phorge.test/T1');
  assert.strictEqual(t1.state, 'Open');
  assert.strictEqual(t1.stateClass, 'open');
  assert.deepStrictEqual(t1.assignees, ['Member Test']);
  assert.strictEqual((t1 as any).column, 'In Progress');
  assert.deepStrictEqual(open.find((i) => i.id === 'T2')!.labels, ['Documentation'], 'the task\'s other projects are its labels');
  assert.deepStrictEqual(t1.labels, []);
  const mine = await p.list(SCOPE, { view: 'mine', limit: 20 } as any);
  assert.deepStrictEqual(mine.map((i) => i.id), ['T1']);
  const owner = await p.list(SCOPE, { view: 'assigned', who: 'owner', limit: 20 } as any);
  assert.deepStrictEqual(owner.map((i) => i.id), [], 'owner\'s task is resolved: not open');
  await assert.rejects(p.list(SCOPE, { view: 'assigned', who: 'nobody', limit: 20 } as any), /nobody is not someone Webship site has/);
  const query = await p.list(SCOPE, { view: 'query', text: 'GRETING', limit: 20 } as any);
  assert.deepStrictEqual(query.map((i) => i.id), ['T2'], 'a search in the title and the description');
});

test('one task: its author and each comment\'s author by their standing in the project; the last editor', async () => {
  const { p } = provider();
  const t1 = await p.get(SCOPE, 'T1');
  assert.strictEqual(t1.id, 'T1');
  assert.match(t1.body, /prints \*\*Helo\*\*/, 'the description as it was written, in Remarkup');
  assert.deepStrictEqual(t1.author, { name: 'Owner Test', association: 'member' });
  assert.deepStrictEqual(t1.comments.map((c) => [c.author.name, c.author.association, c.body]), [['Owner Test', 'member', 'Seen on the test site: the greeting prints Helo.']]);
  assert.strictEqual(t1.lastEditor, undefined, 'the only comment is its author\'s');
  const t3 = await p.get(SCOPE, '3');
  assert.strictEqual(t3.state, 'Resolved');
  assert.strictEqual(t3.stateClass, 'done');
  assert.deepStrictEqual(t3.lastEditor, { name: 'Member Test', association: 'member' });
  await assert.rejects(p.get(SCOPE, 'T99'), /T99 is not a task the account can see/);
  await assert.rejects(p.get(SCOPE, 'D1'), /not a task: D1/);
  await assert.rejects(p.get({ id: 'Documentation', name: 'Documentation', web: '' }, 'T1'), /T1 is not a task of Documentation/);
});

test('the writes: a comment, a status, tags, an assignee and a new task, as the person', async () => {
  const { p, calls } = provider();
  const edits = () => calls.filter((c) => c.method === 'maniphest.edit').map((c) => c.params);
  assert.deepStrictEqual(await p.comment!(SCOPE, 'T2', 'Checked'), { ok: true, error: '', url: 'https://phorge.test/T2', result: { object: { id: 9, phid: 'PHID-TASK-new' }, transactions: [] } } as any);
  const t2 = TASKS.find((t) => t.id === 2);
  assert.deepStrictEqual(edits().pop(), { objectIdentifier: t2.phid, transactions: [{ type: 'comment', value: 'Checked' }] });
  const ways = await p.transitions!(SCOPE, 'T2');
  assert.deepStrictEqual(ways.map((w) => w.id), ['status:resolved', 'status:wontfix', 'status:invalid', 'status:duplicate', 'status:spite'], 'every status but its own');
  assert.strictEqual((await p.transition!(SCOPE, 'T2', 'status:resolved')).ok, true);
  assert.deepStrictEqual(edits().pop()!.transactions, [{ type: 'status', value: 'resolved' }]);
  assert.match((await p.transition!(SCOPE, 'T2', 'status:done')).error, /not a status of Phorge: status:done/);
  assert.strictEqual((await p.labels!(SCOPE, 'T1', ['Documentation'], [])).ok, true);
  assert.deepStrictEqual(edits().pop()!.transactions, [{ type: 'projects.add', value: [project('Documentation').phid] }]);
  assert.match((await p.labels!(SCOPE, 'T1', [], ['Webship site'])).error, /Webship site is the task's own project: it stays/);
  assert.match((await p.labels!(SCOPE, 'T1', ['Nothing such'], [])).error, /no project tag "Nothing such" the account can see/);
  assert.strictEqual((await p.assign!(SCOPE, 'T2', 'me')).ok, true);
  assert.deepStrictEqual(edits().pop()!.transactions, [{ type: 'owner', value: phidOf('member') }]);
  assert.strictEqual((await p.assign!(SCOPE, 'T2', '@owner')).ok, true);
  assert.deepStrictEqual(edits().pop()!.transactions, [{ type: 'owner', value: phidOf('owner') }]);
  assert.match((await p.assign!(SCOPE, 'T2', 'nobody')).error, /nobody is not an account of the site/);
  const made = await p.create!(SCOPE, { title: 'Webship test', body: 'From the dashboard' });
  assert.deepStrictEqual(made, { ok: true, error: '', url: 'https://phorge.test/T9', id: 'T9' });
  assert.deepStrictEqual(edits().pop(), { transactions: [{ type: 'title', value: 'Webship test' }, { type: 'description', value: 'From the dashboard' }, { type: 'projects.set', value: [WEBSHIP.phid] }] });
});

test('what Phorge refuses is said as Phorge gave it', async () => {
  const refused = provider(SETTINGS, () => ({ result: null, error_code: 'ERR-INVALID-AUTH', error_info: 'API token "api-..." has the wrong length.' }));
  await assert.rejects(refused.p.list(SCOPE, { view: 'open', limit: 5 } as any), /Phorge refused the token \(ERR-INVALID-AUTH\): connect again with the site's tool \(--connect <login>\)/);
  const policy = provider(SETTINGS, (c) => (c.method === 'maniphest.edit' ? { result: null, error_code: 'ERR-CONDUIT-CORE', error_info: 'You do not have permission to edit this object.' } : recorded(c)));
  assert.match((await policy.p.comment!(SCOPE, 'T1', 'x')).error, /Phorge refused maniphest\.edit: ERR-CONDUIT-CORE: You do not have permission to edit this object\./);
  const down = provider(SETTINGS, () => 'Bad Gateway', 502);
  await assert.rejects(down.p.list(SCOPE, { view: 'open', limit: 5 } as any), /Phorge answered 502 to user\.whoami|Phorge answered 502 to maniphest\.status\.search|Phorge answered 502 to project\.search/);
});
