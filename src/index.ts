/**
 * Phorge for Webship Workspace: a platform plugin and a provider of the tracker family.
 *
 * What the package carries is placed by the installer from the manifest: the builder and the tool in the sites
 * folders, their functions and argparse under core/scripts/plugins/phorge/ (with the PHP script the builder runs with
 * Phorge's own classes in the web container, the task that keeps Phorge's daemons running, and the first feature of a
 * site), and its AI items (ai/ in this package) in the folder of their kind.
 *
 * What register() adds: the tasks of a Phorge as work items (@webship.co/workspace-tracker): the PHORGE menu on the
 * project rows of sites and code folders that work against a Phorge project, the list, one task, analyze, do the work
 * with the workspace's AI CLI on a branch, and, with writes on, a comment, a status, project tags, an assignee and a
 * new task, each a person's click after a preview. And what the assistant is told.
 *
 * Everything the dashboard is asked for goes through `api`; this package requires nothing from the dashboard's own
 * files, so it can be installed from npm and removed without a trace.
 */

import type { PluginApi } from '@webship.co/workspace-plugin-api';
import { registerTracker } from '@webship.co/workspace-tracker';

import { phorgeTracker } from './lib/tracker';

export { phorgeTracker };

/** The plugin's name: a site is a php project in containers that the plugin claims, and the core's tools call its functions under it. */
export const PLATFORM = 'phorge';

/** The commands the installer places in every sites folder. */
export const COMMANDS = ['cmd-phorge-project.sh', 'cmd-tools-phorge-cli.sh'];

/** The agents the installer places in the AI Agents folder. */
export const AGENTS = ['phorge-site-builder', 'phorge-tester', 'phorge-issue-worker'];

/** The skill the installer places in the AI Skills folder (a folder each, with its SKILL.md). */
export const SKILLS = ['phorge-scenarios'];

/** The slash command the installer places in the AI Commands folder. */
export const AI_COMMANDS = ['phorge-test'];

/** The prompts the installer places in the AI Prompts folder: each a whole launch command for a new session. */
export const PROMPTS = ['phorge-build-and-test', 'phorge-issue-to-branch'];

/** What the assistant is told about Phorge sites in this workspace (the tasks are told by the tracker). */
export function assistantContext(): string {
  return [
    'Phorge (a plugin, @webship.co/workspace-phorge), the open-source software development platform: a site is built with',
    '`bash cmd-phorge-project.sh <name> --install --add-users --sample-content` from a sites folder (dev, test, sandboxes, demos):',
    'Phorge 2026.27 with its stable fixes, its code at the commits the plugin pins (fetched from github.com/phorgeit and checked), on the Workspace\'s php stack (Apache, PHP 8.3, MariaDB 11.4),',
    'on DDEV at https://<name>.ddev.site, or with `--runtime docker`, `podman` or `kubernetes` at the address the runtime gives it (a core with pcntl in its php stack, 1.0.52 or later).',
    'Phorge keeps a database per application (phabricator_*), which it makes as the project\'s MariaDB root; the row\'s Backup and Import go through the plugin (Phorge\'s own bin/storage dump, and an import that checks the dump first).',
    'Its daemons (phd) run beside the web server as the project\'s task. The builder asks for 768 MB of free memory before it starts. Phorge\'s core only: no extension is added.',
    '`--install` makes its username and password provider (sign-up off) and the workspace account its administrator, then locks the providers (bin/auth lock);',
    '`--add-users` adds the default accounts (owner and member, members of the project Webship site; reader and stranger, outside it), each @example.com, logging in with its username, and the project with its workboard (Backlog, In Progress, Done);',
    '`--sample-content` adds four tasks of Webship site on its workboard (open, resolved, one only the project\'s members see), with an assignee, subscribers and comments.',
    'Phorge has no roles beyond its administrators: what an account may do comes from policies; the sample tasks are seen by every account and edited by the project\'s members.',
    '`bash cmd-tools-phorge-cli.sh <name>` says what the site is, its daemons, its counts and its accounts;',
    '`--sample-content` adds the sample content later, `--tidy` destroys the tasks a stopped test run left ("Webship test …") and the projects a test made, `--add-users` gives the default accounts back their values and `--cancel-users` keeps them from logging in,',
    'and `--connect <login>` points the dashboard\'s Phorge at the site as that account (a new Conduit API token in the plugin\'s settings, never shown, in the place of its earlier one).',
    '`bash cmd-tools-testing.sh <name>` sets up webship-js with the Phorge step pack; `--run` runs the suite.',
    `For Phorge sites hand over to the agent \`${AGENTS[0]}\`, for testing one to \`${AGENTS[1]}\`, for working a task to \`${AGENTS[2]}\`.`,
    `The plugin also places the skill ${SKILLS.map((a) => `\`${a}\``).join(', ')} (the step pack's phrases, by area) in ai-skills/,`,
    `the command ${AI_COMMANDS.map((a) => `\`/${a} <site>\``).join(', ')} in ai-commands/ and the prompts ${PROMPTS.map((a) => `\`${a}\``).join(' and ')} in ai-prompts/.`,
    'Never run Phorge\'s tools on the host for a project; removing the project removes its databases and its files too.',
  ].join(' ');
}

export function register(api: PluginApi): void {
  registerTracker(api, phorgeTracker(api));
  if (typeof api.addAssistantContext === 'function') api.addAssistantContext(assistantContext);
}
