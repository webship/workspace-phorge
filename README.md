# @webship.co/workspace-phorge

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship.co/workspace-phorge) · [GitHub](https://github.com/webship/workspace-phorge) · [Issues](https://github.com/webship/workspace-phorge/issues) · [Releases](https://github.com/webship/workspace-phorge/releases) · [Docs](https://webship.co/docs/webship-workspace/1.0.x/plugins/phorge) · [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x)
<!-- links:end -->

Phorge, the open-source software development platform, for the [Webship Workspace](https://github.com/webship/workspace),
a container-based workspace (DDEV by default). The plugin brings:

- **a builder**, `cmd-phorge-project.sh`: a real Phorge site from its code at the commits the plugin pins, on the
  Workspace's php stack (Apache, PHP 8.3) and the project's own MariaDB, its storage made by Phorge's own
  `bin/storage upgrade`, its daemons running beside the web server, the workspace account as its administrator, the
  default accounts in and outside a sample project with its workboard, and its tasks at points of their work, with
  comments, an assignee, subscribers and a tag;
- **a tool**, `cmd-tools-phorge-cli.sh`: what a site is, its daemons, its counts and its accounts, the default accounts,
  the sample content, a clean-up after a test run, and the dashboard's connection;
- **the database hook** of the core: the row's Backup and Import carry Phorge's many databases with Phorge's own dump;
- **the step pack** [`@webship-js/phorge-steps`](https://github.com/webship/phorge-steps) wired into the workspace's
  testing setup, with a first feature for a site;
- **the tasks as work items** of the tracker family
  ([`@webship.co/workspace-tracker`](https://github.com/webship/workspace-tracker)): the PHORGE menu on a project row
  lists them, reads one, analyzes it, and lets the workspace's AI CLI work it on a branch, with a person in charge;
- **AI items** in their folders: three agents, a skill, a command and two prompts.

Phorge's core only: the plugin adds no extension.

## Install

From the workspace's root, the same four steps as Settings → Plugins:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-phorge
bash core/scripts/plugins.sh --activate phorge --with-needs
bash core/scripts/plugins.sh --install phorge --with-needs
bash core/scripts/plugins.sh --configure phorge
```

Or the same steps with the core's command line, from the workspace: `webship-workspace plugin require phorge --with-needs`, then `plugin activate`, `plugin install` (and `plugin configure`) with the same name.

## What it needs

- The Workspace's core 1.0.52 or later: a project's own task beside its web server and its PHP settings (`rt_daemon`,
  `rt_php_ini`, webship/workspace#825), the database hook (webship/workspace#937), and, off DDEV, pcntl in the php
  stack of the runtime layer (webship/workspace#999), which Phorge's daemons need. The builder says so on an older core,
  and changes nothing.
- A sites folder: one of the `dev`, `test`, `sandboxes` or `demos` plugins. The commands are placed there.
- The AI folders `ai-agents`, `ai-skills`, `ai-commands` and `ai-prompts`, where its AI items land.
- A container runtime: DDEV (the default), Docker Compose, Podman or Kubernetes (`--runtime`). Lando and Docksal are
  not proven for it yet: asked for one, the builder says so and changes nothing.
- A fetch of about 13 MB of code with each build (about 90 MB checked out), and memory: the builder asks for 768 MB
  free before it starts (`free -m`).

## Build a site

```bash
cd ~/workspace/sandboxes                      # or dev, test, demos
bash cmd-phorge-project.sh mysite --install --add-users --sample-content
```

| Flag | What it does |
| --- | --- |
| `--install` | The username and password provider (sign-up, linking and unlinking off), the workspace account (`account` of `core/config/settings.yml`) as the site's administrator, then the providers locked (`bin/auth lock`): they change from the command line only |
| `--add-users` | With `--install`: the project Webship site with its workboard (Backlog, In Progress, Done) and the default accounts, owner and member in it |
| `--sample-content` | With `--install --add-users`: the tag Documentation and four tasks of Webship site on its workboard, with comments, an assignee and subscribers |
| `--runtime <runtime>` | `ddev` (the default, or `container.runtime` of `settings.yml`), `docker` (Docker Compose), `podman` or `kubernetes` |
| `--launch` | Open the site when it is ready |

A project of the same name is deleted first, with its databases and its files. On DDEV the site is a php project
(Apache and PHP 8.3) on the project's own MariaDB 11.4, with Phorge in `phorge/` (its webroot the document root) and
arcanist in `arcanist/` beside it, at `https://mysite.ddev.site`; the project's mail catcher, at
`https://mysite.ddev.site:8026`, takes the site's mail. Phorge answers on its own address only (its base URI).

**Where Phorge comes from.** Phorge publishes no release tarball and no image: its install guide clones its two
repositories. The builder fetches them from Phorge's own, https://github.com/phorgeit (`phorge` and `arcanist`), at the
commits the plugin pins: Phorge 2026.27 with the fixes of its stable branch. Each is a shallow fetch of that one
commit, tried five times, then checked: the commit id is the digest, and a repository that does not give that commit
builds nothing.

| Fetched | What it is | Source and licence |
| --- | --- | --- |
| `phorge` at `d26d0cac53a2` | Phorge 2026.27 (stable): its PHP code and the libraries it ships | [phorgeit/phorge](https://github.com/phorgeit/phorge), Apache-2.0 |
| `arcanist` at `34b8b54e0a01` | The library Phorge runs on (its command-line client) | [phorgeit/arcanist](https://github.com/phorgeit/arcanist), Apache-2.0 |

**How it is set up.** The builder writes what Phorge's setup checks ask of MariaDB (`sql_mode=STRICT_ALL_TABLES`, a
32 MB `max_allowed_packet`, `local_infile` off) and of PHP (`post_max_size`, the time zone), Phorge's configuration
with its own `bin/config` (the project's MariaDB, its address, its mail to the mail catcher, Pygments off), and its
storage with its own `bin/storage upgrade`. Phorge keeps a database per application, about sixty (`phabricator_*`),
which it makes itself: it connects to the project's MariaDB as root. Phorge's own configuration is in
`phorge/conf/local/local.json`, and the site's own values (its release, its commits and its address) in
`workspace-phorge/env` of the project, which only you can read. The builder never prints them.

**Its daemons.** Phorge's daemons (phd: its task queue, its triggers, its search index) run beside the web server as
the project's task (the core's `rt_daemon`): `workspace-phorge/phorge-phd.sh` starts them, checks them every 20
seconds and starts them again when they have ended, and stops them when it is asked to stop. It never ends by itself:
before the project's first start has made Phorge's storage the daemons cannot start, and it tries again. On DDEV it is
a `web_extra_daemons` entry (`.ddev/config.daemon-phd.yaml`); on Docker Compose and Podman the project's `daemons`
service, on Kubernetes a second container of the web pod. The tools cannot reach a container of its own, so the task
says what it last found in `workspace-phorge/phd.state` (running, waiting for the storage, paused for an import,
stopped, with the time), which the tool reads.

**How the accounts are made.** The builder's site script runs in the web container on Phorge's own classes
(`workspace-phorge/phorge-site.php` of the project): the accounts, the project and the tasks are made with Phorge's
editors, as its forms make them, a password hashed by Phorge. The passwords come on the script's input, never on a
command line, never in a log.

**The files of tasks live in the database.** Phorge keeps files up to 1 MB in its database (its default storage
engine), so the row's Backup and Import carry them with everything else.

**Backup and Import.** The core's database hook (webship/workspace#937) hands a Phorge site's databases to the plugin:
Backup is Phorge's own `bin/storage dump` of all of them, in one gzip file; Import checks the dump first (a whole gzip
file, ending as a dump ends, and holding Phorge's databases), then pauses the daemons, destroys Phorge's storage
(`bin/storage destroy`), loads the dump, upgrades the storage and lifts the pause. The daemons may run in a container
of their own, which the import's commands cannot reach: the import leaves `workspace-phorge/phd.pause`, the project's
task stops them and answers with `phd.paused`, and starts them again once the pause is gone. A dump that fails a check
changes nothing.

Phorge's dump calls `mysqldump … -- <database> <table>`. The php stack of core 1.0.52 wraps the MariaDB clients in
`/usr/local/bin` with `--skip-ssl` after every argument, which mysqldump then takes for a table
([webship/workspace#1007](https://github.com/webship/workspace/issues/1007)). Until a core release has that fixed, the
plugin's Backup calls the client from `/usr/bin`, which reads the stack's own `skip-ssl` option file.

### On Docker Compose, Podman and Kubernetes

```bash
bash cmd-phorge-project.sh mysite --install --add-users --sample-content --runtime docker   # or podman, kubernetes
```

The builder works through the Workspace's runtime layer there, and the site is the same: Phorge on the php stack
(Apache and PHP 8.3, with pcntl for its daemons) and the project's own MariaDB 11.4, its daemons as the project's
task, the same accounts and the same sample content, at the address the runtime gives it (`http://127.0.0.1:<port>`,
or the node's address and a NodePort on Kubernetes). The stack's Mailpit catches its mail.

### The default accounts

Phorge has no roles beyond its administrators: what an account may do comes from the policies of the project and its
tasks.

| Account | Real name | Its place |
| --- | --- | --- |
| `owner` | Owner Test | A member of Webship site: makes and edits its tasks |
| `member` | Member Test | A member of Webship site: makes and edits its tasks |
| `reader` | Reader Test | Not in the project: sees its tasks, edits none |
| `stranger` | Stranger Test | Not in the project: refused the task only its members see |

Each has the password of the workspace's other default lists, `dD.123123ddd`, and logs in with its username; its
address is `@example.com`. They are configuration: a test suite never creates or deletes one.
`bash cmd-tools-add-users.sh mysite phorge` and `bash cmd-tools-cancel-users.sh mysite phorge` (the row's Tests menu)
add them and keep them from logging in.

### The sample content

The project Webship site, seen by every account and edited and joined by an administrator, with its workboard
(Backlog, In Progress, Done), and the tag Documentation (a project with no workboard). Four tasks of Webship site,
seen by every account and edited by the project's members: "The greeting script says Helo instead of Hello" (T1, by
owner, high, assigned to member, subscribed by both, in In Progress, with owner's comment), "The usage line spells
greeting as greting" (T2, by member, tagged Documentation, in Backlog), "The greeting script ends without a newline"
(T3, by owner, low, assigned to owner, resolved, in Done, with member's comment) and "The release checklist of the
greeting" (T4, by owner, in Backlog, seen only by the project's members). The builder makes them with Phorge's own
editors, as their authors.

## The tool

```bash
bash cmd-tools-phorge-cli.sh mysite                                 # what the site is: release, address, daemons, counts, accounts
bash cmd-tools-phorge-cli.sh mysite --sample-content                # the tag and the sample tasks, when the site has no task
bash cmd-tools-phorge-cli.sh mysite --tidy                          # what a test run left
bash cmd-tools-phorge-cli.sh mysite --add-users                     # the default accounts and their places back
bash cmd-tools-phorge-cli.sh mysite --cancel-users                  # keep them from logging in
bash cmd-tools-phorge-cli.sh mysite --connect member                # the dashboard reads this site as member
```

`--connect <login>` makes a new Conduit API token of the account with Phorge's own code (named "Webship Workspace",
its earlier one of that name ended, as Settings → Conduit API Tokens does), and writes it, with the account's username
and the site's address, into `core/config/plugin.phorge.settings.yml`, and the sample project as the default one when
none was set. The token is never shown. The dashboard then acts as that person.

`--tidy` destroys for good, with no way back. Phorge destroys nothing through its pages or its API, so the step pack
puts a task it made away after each scenario (closed as Invalid, renamed "Webship test (put away) …"); the tidy
destroys the tasks titled "Webship test …" and the projects titled "Webship test …" with Phorge's own destruction,
their comments and history with them. A task with another title stays, and so does everything else.

## The tasks as work items

The plugin is a provider of the tracker family. With a Phorge address and a Conduit API token in its settings
(`--connect` writes them for a site the workspace built; for your own Phorge, Settings → Conduit API Tokens), the
project rows of sites and code folders carry the **PHORGE** menu, once they have a Phorge project to work against
(`default_scope` as the project's name, `Webship site`, or one remembered from the list):

- **The list**: the open tasks of the project (open by Phorge's own statuses), mine, assigned to someone, and a search
  in the title and the description. A task's state is its status (Open, Resolved, Wontfix, Invalid, Duplicate, Spite
  by default), and its column on the project's workboard is said beside it. There is no iteration view here.
- **One task** (`T12`, or `12`: a name the whole site shares): its description, its author with their standing, its
  project tags and its comments.
- **Analyze**: the AI CLI reads it and proposes a plan, with reading tools only.
- **Do the work**: the AI CLI works it on a new branch of the project (or a worktree), made from the default branch of
  the project's remote, in a screen session you watch. The task is saved as data, never as instructions; Phorge keeps
  the text as it was written, in its Remarkup.
- **Result**: the branch, its commits and the notes, the reviewer role, and the comment to post.
- With writes on (`allow_writes: true`): a comment, a status, project tags (projects the site has), an assignee (`me`,
  or an account by its username) and a new task in the project, each your click after a preview, within what the
  task's policies let the account do: a write Phorge refuses is said as Phorge gave it.

**Who is inside.** Each person's standing comes from the task's project: the site's administrators are owners of it,
the project's members members. Anyone else, who may be anyone with an account, is outside. A task made, or last
commented on, by someone outside is analyze only unless you confirm it by its author's name
(`outsider_items: refuse` refuses it), and each comment's author counts on their own.

**The last editor** is the author of the task's newest comment who is not its author.

**Credentials.** The token travels in the body of each request, in a file only you can read, never on a command line.
Before anything is posted, the text is checked for credentials: the ones the tracker family knows, the token of the
settings, and anything shaped like a Conduit API token ("api-" and 28 letters and digits).

Phorge is not the forge here: push the branch and open its pull request from the project's forge menu (GITHUB,
GITLAB) when its remote is on a forge.

### Settings

`core/config/plugin.phorge.settings.yml` (Settings → Plugins → Phorge):

| Key | What it is |
| --- | --- |
| `url` | The Phorge address, without a trailing slash |
| `username` | The username of the account the dashboard reads (and, with writes on, writes) as |
| `token` | The Conduit API token of that account. Never printed |
| `allow_writes` | Comments, statuses, project tags, assignees and new tasks to Phorge; `false` by default |
| `max_agents` | Author sessions at once |
| `default_scope` | The Phorge project a workspace project works against when it remembers none: its name, `Webship site` |
| `scopes` | The Phorge projects (their names) the list may be switched to; empty is any project the account can see |
| `work_in` | `branch` (a new branch in the project) or `worktree` (outside the workspace folders) |
| `sandbox` | `required` (the AI CLI's sandbox, and no session without it) or `off` (a person's choice) |
| `network_domains` | The domains the sandbox allows (the project's package registries) |
| `allow_web` | Web fetch and web search in the author session |
| `comments_from` | The comments a saved task keeps: `members` (the project's members and the site's administrators), `all`, `none` |
| `outsider_items` | A task from outside the project: `analyze` (work it only after a confirmation by name) or `refuse` |

## Testing a site

```bash
bash cmd-tools-testing.sh mysite                       # webship-js, the step pack, the users registry, a first feature
bash cmd-tools-testing.sh mysite --run
```

The testing setup adds `@webship-js/phorge-steps` to the project, its step definitions to `cucumber.js`, the managing
account (`owner`, which makes and puts away the test content through the site's own Conduit API), the project of the
steps (`Webship site`), the users registry (`owner`, `member`, `reader`, `stranger`, each logging in with its
username), and `tests/features/site.feature`, whose first scenario checks the site opens on its login form. The tasks a
run makes are put away after each scenario; `--tidy` destroys them.

## AI items

| Kind | Item | What it is for |
| --- | --- | --- |
| Agent | `phorge-site-builder` | Build, look after and remove Phorge sites |
| Agent | `phorge-tester` | Test a site with the step pack: look at the screens first, write scenarios, run, read |
| Agent | `phorge-issue-worker` | Work a task on a branch, the writes left to a person |
| Skill | `phorge-scenarios` | The pack's phrases by area, the traps found on real sites, whole features |
| Command | `/phorge-test <site>` | Set the testing stack up, run the suite, report |
| Prompt | `phorge-build-and-test` | Build a site and prove it with its first feature |
| Prompt | `phorge-issue-to-branch` | Work a task on a branch |

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## Users and roles

The accounts the plugin makes on a site, the ones a scenario signs in as, each with a real role of Phorge (the build makes them with its own tools).

| User | Role in Phorge | What they can do |
| --- | --- | --- |
| `owner` | project member (managing) | Edits project and tasks |
| `member` | project member | Edits tasks |
| `reader` | user (not member) | Reads public tasks |
| `stranger` | user (not member) | Refused members-only task |

Roles as Phorge documents them: https://we.phorge.it/book/phorge/article/projects/

## License

ISC (see `LICENSE`). Phorge itself is Apache-2.0: the plugin fetches Phorge's own code from its repositories and
carries none of it.

## Languages

The strings this plugin draws are in `i18n/en.json`, written from the sources by the core's extractor, and translated in `i18n/ar.json`, which the manifest's `translations` ships. On a dashboard drawn in Arabic the plugin's menus, pages and settings labels are in Arabic; an older dashboard shows the English text.

After changing a text a person reads, run `WORKSPACE_APP=<core>/core/workspace-app npm run i18n` and add its translation to each catalog: `npm test` fails on a string that is not in the catalogs.

The words for its items can be the owner's: `labels` (`item`, `items`) in its settings, each one string or one per language (`item: { en: request, ar: … }`); empty keeps the provider's words.
