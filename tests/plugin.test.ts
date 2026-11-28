import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn, spawnSync } from 'child_process';

import { assistantContext, PLATFORM, COMMANDS, AGENTS, SKILLS, AI_COMMANDS, PROMPTS } from '../src/index';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const manifest = pkg.workspacePlugin;
const FUN = read('scripts/functions/fun-phorge.sh');
const SITE = read('scripts/phorge-site.php');
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = (prefix: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); made.push(d); return d; };

/** A function of the builder's functions file, as written. */
const fn = (name: string) => {
  const start = FUN.indexOf(`function ${name}()`);
  assert.ok(start >= 0, `the functions file has ${name}()`);
  return FUN.slice(start, FUN.indexOf('\n}\n', start) + 2);
};
/** A function of the site script, as written. */
const php = (name: string) => {
  const start = SITE.indexOf(`function ${name}(`);
  assert.ok(start > 0, `the site script has ${name}()`);
  return SITE.slice(start, SITE.indexOf('\n}\n', start) + 2);
};

test('the manifest names the platform, and every file it names ships', () => {
  assert.strictEqual(manifest.name, PLATFORM);
  const named = [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, ...manifest.scripts.machine,
    ...manifest.ai.agents, ...manifest.ai.skills, ...manifest.ai.commands, ...manifest.ai.prompts, ...manifest.features, manifest.settingsTemplate, manifest.labels];
  for (const f of named) assert.ok(fs.existsSync(path.join(PKG, f)), `${f} is in the package`);
  for (const f of named) assert.ok(pkg.files.includes(f.split('/')[0]), `${f} is published with the package`);
  assert.deepStrictEqual(manifest.commands.files.map((f: string) => path.basename(f)), COMMANDS);
  assert.deepStrictEqual(manifest.ai.agents.map((f: string) => path.basename(f, '.md')), AGENTS);
  assert.deepStrictEqual(manifest.ai.skills.map((f: string) => path.basename(f)), SKILLS);
  assert.deepStrictEqual(manifest.ai.commands.map((f: string) => path.basename(f, '.md')), AI_COMMANDS);
  assert.deepStrictEqual(manifest.ai.prompts.map((f: string) => path.basename(f, '.md')), PROMPTS);
  assert.deepStrictEqual(manifest.commands.types, ['sites'], 'the commands go to sites folders only');
  assert.deepStrictEqual(manifest.typeActions, { phorge: ['sites', 'code'] }, 'the PHORGE menu on the rows of sites and code folders');
  const names = manifest.scripts.machine.map((f: string) => path.basename(f));
  assert.strictEqual(new Set(names).size, names.length, 'the machine files have names of their own');
  assert.deepStrictEqual(names, ['phorge-site.php', 'phorge-phd.sh', 'site.feature']);
  assert.deepStrictEqual(manifest.features, ['features/phorge.feature', 'features/phorge-runtimes.feature']);
  assert.strictEqual(manifest.featuresSite, 'cmd-phorge-project.sh ci-phorge --install --add-users --sample-content --runtime docker', 'CI builds a site on Docker Compose for the features');
  assert.deepStrictEqual(pkg.dependencies, { '@webship.co/workspace-tracker': '^1.0.2' });
  assert.ok(manifest.summary.length <= 110, 'the catalogue line shows at most 110 characters');
});

test('every command finds the workspace by itself, names its folder, and sources its args from where the installer puts them', () => {
  for (const f of manifest.commands.files) {
    const src = read(f);
    assert.match(src, /^#!\/usr\/bin\/env bash/, `${f} is a bash script`);
    assert.match(src, /WORKSPACE_SCRIPTS="\$\{WORKSPACE_SCRIPTS:-\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/core\/scripts" && pwd\)\}"/, `${f} locates the tooling from its own path`);
    assert.match(src, /workspace\.__WORKSPACE__\.settings\.yml/, `${f} loads the settings of the folder it is installed into`);
    assert.match(src, /source \$\{WORKSPACE_SCRIPTS\}\/plugins\/phorge\/args\/arg-[a-z-]+\.sh \|\| exit 1 ;/, `${f} reads its arguments from the plugin's args`);
    const last = src.trim().split('\n').pop() as string;
    assert.match(FUN, new RegExp(`^function ${last.replace(/ ;$/, '')}\\(\\)`, 'm'), `${f} ends by calling a function the plugin defines`);
  }
  assert.match(read('commands/cmd-phorge-project.sh'), /^# workspace-name: Phorge \(software development platform\)$/m, 'the builder carries the name the Build list shows');
  assert.doesNotMatch(read('commands/cmd-tools-phorge-cli.sh'), /^# workspace-name:/m, 'a tool is not a builder');
});

test('every shell script parses', () => {
  for (const f of [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, 'scripts/phorge-phd.sh']) {
    const r = spawnSync('bash', ['-n', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
});

const PHP = spawnSync('php', ['--version'], { encoding: 'utf8' }).status === 0;

test('the site script is PHP that parses', { skip: PHP ? false : 'no php on this machine (the workspace runs PHP in containers only); the CI runner has one' }, () => {
  const r = spawnSync('php', ['-l', path.join(PKG, 'scripts/phorge-site.php')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});

test('the site script runs on Phorge\'s own classes in the web container, and each verb does what it says', () => {
  assert.match(SITE, /^\$root = getenv\('PHORGE_ROOT'\) \?: '\/var\/www\/html\/phorge';\nrequire_once \$root\.'\/scripts\/init\/init-script\.php';$/m, 'Phorge\'s own bootstrap for its scripts');
  assert.match(SITE, /^\$input = stream_get_contents\(STDIN\);$/m, 'what it reads comes on its input');
  for (const verb of ['auth', 'admin', 'project', 'accounts', 'token', 'sample', 'cancel', 'counts', 'list', 'tidy']) {
    assert.match(SITE, new RegExp(`^    case '${verb}': `, 'm'), `the site script answers ${verb}`);
  }
  const auth = php('auth');
  assert.match(auth, /new PhabricatorPasswordAuthProvider\(\)/, 'the username and password provider');
  assert.match(auth, /->setShouldAllowRegistration\(0\)/, 'with no sign-up: an administrator makes the accounts');
  const account = php('site_account');
  assert.match(account, /id\(new PhabricatorUserEditor\(\)\)->setActor\(\$user\)->createNewUser\(\$user, \$email\);/, 'an account made as Phorge\'s registration makes one');
  assert.match(account, /PhabricatorUserDisableTransaction::TRANSACTIONTYPE, false/, 'an account that is there is enabled again');
  assert.match(account, /PhabricatorUserEmpowerTransaction::TRANSACTIONTYPE, \(bool\)\$is_admin/, 'an administrator only when asked');
  // A new administrator is made one in the transaction that makes the account, as Phorge's own setup does: the daemons'
  // work on a new account cannot load it before, and write it back as it was (seen once on CI and once on DDEV).
  const made = account.indexOf('createNewUser($user, $email)');
  const empowered = account.indexOf('site_user_change($user, PhabricatorUserEmpowerTransaction::TRANSACTIONTYPE, true);');
  const committed = account.indexOf('$user->saveTransaction();');
  assert.ok(made > 0 && made < empowered && empowered < committed, 'createNewUser, then the empowering, then the commit');
  assert.match(php('admin'), /if \(!\$user->getIsAdmin\(\) \|\| \$user->getIsDisabled\(\)\) \{/, 'and the administrator is checked after');
  assert.match(php('site_password'), /->setPassword\(new PhutilOpaqueEnvelope\(\$password\), \$user\)->save\(\);/, 'its password hashed by Phorge, as its Settings → Password does');
  const accounts = php('accounts');
  assert.match(accounts, /if \(\$role === 'owner' \|\| \$role === 'member'\) \{/, 'owner and member in the project');
  assert.match(accounts, /PhabricatorProjectProjectHasMemberEdgeType::EDGECONST/, 'the membership through the project\'s own editor');
  const project = php('project');
  assert.match(project, /PhabricatorPolicies::POLICY_USER/, 'every account sees the project');
  assert.match(project, /if \(isset\(\$in\['workboard'\]\) && !\$in\['workboard'\]\) \{/, 'a tag has no workboard');
  assert.match(project, /->setProperty\('isDefault', true\)/, 'a workboard\'s first column is its default one, as Create Workboard makes it');
  const token = php('token');
  assert.ok(token.indexOf('->setExpires(PhabricatorTime::getNow() - 1)') > 0 && token.indexOf('->setExpires(PhabricatorTime::getNow() - 1)') < token.indexOf('initializeNewToken('), 'a token of the same name ends first');
  const sample = php('sample');
  assert.match(sample, /The sample tasks are there already\./, 'once');
  assert.match(sample, /ManiphestTask::initializeNewTask\(\$author\)/, 'each task by its author');
  assert.match(sample, /empty\(\$row\['restricted'\]\) \? PhabricatorPolicies::POLICY_USER : \$project->getPHID\(\)/, 'every account sees a task; a restricted one, the members alone');
  assert.match(sample, /PhabricatorTransactions::TYPE_EDIT_POLICY, \$project->getPHID\(\)/, 'the project\'s members edit them');
  assert.match(php('cancel'), /if \(\$user && !\$user->getIsDisabled\(\) && !\$user->getIsAdmin\(\)\) \{/, 'a cancelled account cannot log in; an administrator is never cancelled');
  const tidy = php('tidy');
  assert.match(tidy, /'SELECT id, title FROM %T WHERE title LIKE %>', id\(new ManiphestTask\(\)\)->getTableName\(\), 'Webship test'/, 'only the tasks of a test run');
  assert.match(tidy, /\$engine->destroyObject\(\$task\);/, 'Phorge\'s own destruction: the task goes with its comments and its history');
  assert.match(tidy, /'SELECT id, name FROM %T WHERE name LIKE %>', id\(new PhabricatorProject\(\)\)->getTableName\(\), 'Webship test'/, 'and only the projects a test made');
  assert.match(php('counts'), /'open_tasks' => \(int\)\$open\['N'\]/, 'the open tasks apart: a run puts its tasks away closed');
});

test('the code: Phorge\'s two repositories at pinned commits, fetched shallow with retries, and checked before anything is built', () => {
  assert.match(FUN, /^readonly PHORGE_RELEASE='2026\.27';$/m);
  assert.match(FUN, /^readonly PHORGE_COMMIT='[0-9a-f]{40}';$/m);
  assert.match(FUN, /^readonly ARCANIST_COMMIT='[0-9a-f]{40}';$/m);
  assert.match(FUN, /^readonly PHORGE_REPOSITORIES='https:\/\/github\.com\/phorgeit';$/m);
  const fetch = fn('phorge_fetch');
  assert.match(fetch, /for pair in "phorge \$\{PHORGE_COMMIT\}" "arcanist \$\{ARCANIST_COMMIT\}" ; do/);
  assert.match(fetch, /for i in 1 2 3 4 5 ; do\n\s+git fetch -q --depth 1 origin "\$\{sha\}" && break ;/, 'a shallow fetch of the commit alone, tried five times');
  assert.match(fetch, /if \[ "\$\(git rev-parse HEAD\)" != "\$\{sha\}" \] ; then/, 'the commit checked: the commit id is the digest');
  const build = fn('phorge_build');
  assert.ok(build.indexOf('phorge_fetch "${project_path}" || exit 1') < build.indexOf('ddev config'), 'the code is checked before the project is made');
  // A repository that does not hold the pinned commit builds nothing.
  const dir = tmp('phorge-fetch-');
  const origin = path.join(dir, 'origin');
  spawnSync('bash', ['-c', `git init -q "${origin}" && cd "${origin}" && git -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m one`], { encoding: 'utf8' });
  const r = spawnSync('bash', ['-c', [
    `source "${path.join(PKG, 'scripts/functions/fun-phorge.sh')}" 2>/dev/null`,
    // The commits pinned are the ones of this function's copy: none of them is in the test's repository.
    `PHORGE_REPOSITORIES_TEST="${dir}"`,
    `eval "$(declare -f phorge_fetch | sed 's#\${PHORGE_REPOSITORIES}/\${repo}.git#${origin}#; s#sleep 5 ;#:#')"`,
    `phorge_fetch "${dir}/site" ; echo "fetch: $?"`,
  ].join('\n')], { encoding: 'utf8' });
  assert.match(r.stdout + r.stderr, /phorge could not be fetched from/, 'a commit the repository does not have is not fetched');
  assert.match(r.stdout, /^fetch: 1$/m, 'and nothing is built');
});

test('the runtimes: DDEV, Docker Compose, Podman and Kubernetes; another, an older core and a machine with too little memory are refused before anything is changed', () => {
  assert.match(read('scripts/args/arg-phorge.sh'), /choices=\['ddev', 'docker', 'podman', 'kubernetes'\]/);
  const build = fn('phorge_build');
  const guard = build.indexOf('case "${runtime}" in');
  const removed = build.indexOf('drop_database');
  assert.ok(guard > 0 && guard < removed && guard < build.indexOf('ddev config'), 'the runtime is asked first');
  assert.match(build, /case "\$\{runtime\}" in\n\s+ddev\|docker\|podman\|kubernetes\) ;;/, 'the four runtimes the plugin was proven on');
  assert.ok(build.includes('Phorge builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed.'));
  for (const [what, needle] of [['the runtime layer', 'declare -f rt_claim'], ['pcntl in the php stack', 'docker-php-ext-install[^#]*\\bpcntl\\b'], ['the project\'s own task', 'declare -f rt_daemon'], ['the free memory', 'phorge_free_memory']]) {
    const at = build.indexOf(needle);
    assert.ok(at > guard && at < removed, `${what} is asked before anything is removed`);
  }
  assert.match(build, /core 1\.0\.52, webship\/workspace#999/, 'an older core is named: its php stack has no pcntl, which the daemons need');
  assert.match(FUN, /^readonly PHORGE_MEMORY_MB=768;$/m);
  assert.match(FUN, /^readonly PHORGE_PHP='8\.3';$/m);
  assert.match(FUN, /^readonly PHORGE_DATABASE='mariadb:11\.4';$/m);
  assert.match(build, /ddev config --project-type=php --docroot=\$\{PHORGE_DOCROOT\} --php-version=\$\{PHORGE_PHP\} --webserver-type=apache-fpm \\\n\s+--project-name=\$\{PROJECT_NAME\} --database=\$\{PHORGE_DATABASE\} --nodejs-version=\$\(ddev_nodejs_version\)/, 'on DDEV a php project on MariaDB 11.4, with the workspace\'s Node.js');
  assert.match(build, /ddev config --project-type=php --docroot=\$\{PHORGE_DOCROOT\} --php-version=\$\{PHORGE_PHP\} --project-name=\$\{PROJECT_NAME\} \\\n\s+--database=\$\{PHORGE_DATABASE\} --auto/, 'elsewhere the runtime\'s own php stack, on the same database');
  assert.ok(build.indexOf('base_url="$(phorge_url)"') > build.indexOf('phorge_write_config'), 'the address is read once the runtime has given the project its port');
  const config = fn('phorge_write_config');
  assert.match(config, /\( cd "\$\{project_path\}" && rt_daemon phd "bash \/var\/www\/html\/\$\{PHORGE_FILES\}\/phorge-phd\.sh" \) \|\| return 1 ;/, 'the daemons as the project\'s task, on every runtime');
  assert.match(config, /\( cd "\$\{project_path\}" && rt_claim phorge \) \|\| return 1 ;/, 'elsewhere the plugin claims the project');
  assert.match(config, /'sql_mode=STRICT_ALL_TABLES' 'max_allowed_packet=33554432' 'local_infile=0'/, 'what Phorge\'s setup checks ask of MariaDB');
  assert.match(fn('phorge_configure'), /\.\/bin\/config set mysql\.user root/, 'Phorge makes its databases as the project\'s MariaDB root');
  assert.match(fn('phorge_configure'), /\.\/bin\/storage upgrade --force/, 'its storage made by its own upgrade');
});

test('the daemons\' task never ends by itself: it starts them, tries again until it can, pauses for an import and stops them when asked', async () => {
  const dir = tmp('phorge-phd-');
  fs.mkdirSync(path.join(dir, 'phorge', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'files'));
  // The task beside the site's files, as the builder places it; a stand-in of bin/phd that logs what it was asked:
  // "status" answers what the file "running" says, "start" fails while the file "nostorage" is there, as before the
  // project's first start has made Phorge's storage.
  fs.copyFileSync(path.join(PKG, 'scripts/phorge-phd.sh'), path.join(dir, 'files', 'phorge-phd.sh'));
  fs.writeFileSync(path.join(dir, 'phorge', 'bin', 'phd'), [
    '#!/usr/bin/env bash',
    'd="$(dirname "$0")/../.."',
    'echo "$1" >> "$d/asked"',
    'case "$1" in',
    '  status) [ -f "$d/running" ] && echo "  1234 php ./phd-daemon" ;;',
    '  start) [ ! -f "$d/nostorage" ] && : > "$d/running" ;;',
    '  stop) rm -f "$d/running" ;;',
    'esac',
    '',
  ].join('\n'), { mode: 0o755 });
  const asked = () => fs.readFileSync(path.join(dir, 'asked'), 'utf8').trim().split('\n');
  const until = async (test: () => boolean, ms: number) => { const end = Date.now() + ms; while (!test() && Date.now() < end) await new Promise((r) => setTimeout(r, 100)); return test(); };
  fs.writeFileSync(path.join(dir, 'nostorage'), '');
  const child = spawn('bash', [path.join(dir, 'files', 'phorge-phd.sh')], { env: { ...process.env, PHORGE_ROOT: path.join(dir, 'phorge') }, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr!.on('data', (b) => { stderr += String(b); });
  try {
    // Before the storage is made, the daemons cannot start: the task says so once, and keeps running.
    assert.ok(await until(() => /could not start/.test(stderr), 5000), 'it says the daemons could not start');
    assert.match(fs.readFileSync(path.join(dir, 'files', 'phd.state'), 'utf8'), /^waiting \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n$/, 'and phd.state says it waits, with the time');
    assert.deepStrictEqual(asked().slice(0, 3), ['stop', 'status', 'start'], 'those a stopped container left are stopped first');
    assert.strictEqual(child.exitCode, null, 'and it does not end');
    // The storage made, the next check starts them (every 20 seconds).
    fs.rmSync(path.join(dir, 'nostorage'));
    assert.ok(await until(() => fs.existsSync(path.join(dir, 'running')), 25000), 'the daemons started at the next check');
    assert.ok(await until(() => /^running 1 /.test(fs.readFileSync(path.join(dir, 'files', 'phd.state'), 'utf8')), 5000), 'phd.state: running, one process');
    // An import leaves phd.pause: the task stops them and answers with phd.paused; the pause lifted, it starts them.
    fs.writeFileSync(path.join(dir, 'files', 'phd.pause'), '');
    assert.ok(await until(() => fs.existsSync(path.join(dir, 'files', 'phd.paused')), 5000), 'phd.paused answers phd.pause');
    assert.ok(!fs.existsSync(path.join(dir, 'running')), 'the daemons are stopped while the pause is there');
    assert.match(fs.readFileSync(path.join(dir, 'files', 'phd.state'), 'utf8'), /^paused /);
    fs.rmSync(path.join(dir, 'files', 'phd.pause'));
    assert.ok(await until(() => !fs.existsSync(path.join(dir, 'files', 'phd.paused')) && fs.existsSync(path.join(dir, 'running')), 5000), 'the pause lifted, they run again');
  } finally {
    // Asked to stop (TERM), it stops the daemons and ends cleanly.
    child.kill('SIGTERM');
  }
  const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c)));
  assert.strictEqual(code, 0, 'it ends cleanly');
  assert.strictEqual(asked().pop(), 'stop', 'and stops the daemons on its way out');
  assert.ok(!fs.existsSync(path.join(dir, 'running')));
  assert.match(fs.readFileSync(path.join(dir, 'files', 'phd.state'), 'utf8'), /^stopped /, 'phd.state: stopped');
});

test('the tool says what the daemons\' task last said, which it can read on every runtime', () => {
  const dir = tmp('phorge-state-');
  fs.mkdirSync(path.join(dir, 'workspace-phorge'));
  const said = (line: string | null, ago: number) => {
    const file = path.join(dir, 'workspace-phorge', 'phd.state');
    if (line === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, `${line} ${new Date(Date.now() - ago * 1000).toISOString().replace(/\.\d+Z$/, 'Z')}\n`);
    return spawnSync('bash', ['-c', `source "${path.join(PKG, 'scripts/functions/fun-phorge.sh')}" 2>/dev/null ; phorge_daemons`], { cwd: dir, encoding: 'utf8' }).stdout.trim();
  };
  assert.match(said('running 1', 5), /^running \(1 process\(es\), checked [5-9] s ago\)$/);
  assert.match(said('waiting', 3), /^not started yet: Phorge's storage is not ready \(checked [3-7] s ago\)$/);
  assert.strictEqual(said('paused', 1), 'paused for an import');
  assert.strictEqual(said('stopped', 600), 'stopped, with the project', 'a stopped project is not asked to run');
  assert.match(said('running 1', 300), /; the project's task has said nothing for 30\d s: is the project running\?$/);
  assert.strictEqual(said(null, 0), 'the project\'s task has said nothing yet (is the project running?)');
});

test('the database hook: Phorge\'s own dump of all its databases, and an import that checks the dump before it destroys anything', () => {
  for (const name of ['phorge_is_project', 'phorge_db_extension', 'phorge_export_db', 'phorge_import_db']) {
    assert.match(FUN, new RegExp(`^function ${name}\\(\\) \\{`, 'm'), `${name} is defined`);
  }
  assert.match(fn('phorge_export_db'), /\.\/bin\/storage dump --compress --output \/var\/www\/html\/\$\{tmp\} --overwrite/);
  assert.match(fn('phorge_export_db'), /gzip -t "\$\{tmp\}"/, 'a dump that is not whole is not kept');
  assert.match(fn('phorge_export_db'), /phorge_exec "PATH=\/usr\/bin:\/bin:\\\$\{PATH\} \.\/bin\/storage dump/, 'the MariaDB client from /usr/bin, past the stack\'s wrapper of core 1.0.52 (webship/workspace#1007)');
  const imp = fn('phorge_import_db');
  const order = ['gzip -t', '-- Dump completed', 'phabricator_', ': > "${pause}"', './bin/phd stop', './bin/storage destroy --force', 'mysql -h db -uroot -proot', './bin/storage upgrade --force', '# The pause lifted'];
  let at = -1;
  for (const step of order) {
    const next = imp.indexOf(step);
    assert.ok(next > at, `${step} comes in its order`);
    at = next;
  }
  // A dump that is not whole, or not Phorge's, changes nothing.
  const dir = tmp('phorge-import-');
  const run = (content: string) => {
    fs.writeFileSync(path.join(dir, 'dump.sql'), content);
    spawnSync('gzip', ['-f', path.join(dir, 'dump.sql')]);
    fs.writeFileSync(path.join(dir, 'asked'), '');
    // The project's task, as it answers a pause at once; the commands of the web container, logged.
    fs.mkdirSync(path.join(dir, 'workspace-phorge'), { recursive: true });
    return spawnSync('bash', ['-c', [
      `source "${path.join(PKG, 'scripts/functions/fun-phorge.sh')}" 2>/dev/null`,
      'phorge_exec() { echo "$1" >> asked ; } ; ddev() { echo "ddev $*" >> asked ; }',
      'sleep() { [ -e workspace-phorge/phd.pause ] && : > workspace-phorge/phd.paused ; [ -e workspace-phorge/phd.pause ] || rm -f workspace-phorge/phd.paused ; }',
      'phorge_import_db dump.sql.gz ; echo "import: $?" ; ls workspace-phorge | sed "s/^/left: /"',
    ].join('\n')], { cwd: dir, encoding: 'utf8' });
  };
  let r = run('CREATE DATABASE `phabricator_user`;\n');
  assert.match(r.stdout, /^import: 1$/m);
  assert.match(r.stderr, /is not a whole dump \(gzip, and mysqldump's last line\): nothing was changed\./);
  r = run('CREATE DATABASE `other`;\n-- Dump completed on 2026-11-28 17:45:49\n');
  assert.match(r.stdout, /^import: 1$/m);
  assert.match(r.stderr, /holds no database of Phorge's \(phabricator_\*\): nothing was changed\./);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'asked'), 'utf8'), '', 'nothing was asked of the site');
  r = run('CREATE DATABASE /*!32312 IF NOT EXISTS*/ `phabricator_user`;\n-- Dump completed on 2026-11-28 17:45:49\n');
  assert.match(r.stdout, /^import: 0$/m);
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, 'asked'), 'utf8').trim().split('\n').map((l) => l.replace(/\.phorge-import-\d+/, 'TMP')),
    ['./bin/phd stop', './bin/storage destroy --force', 'ddev exec gzip -dc /var/www/html/TMP.sql.gz | mysql -h db -uroot -proot', './bin/storage upgrade --force'],
    'no daemon is started from the web container: the project\'s task starts them again once the pause is lifted');
  assert.doesNotMatch(r.stdout, /^left: /m, 'the pause is lifted, and the task said so');
  assert.doesNotMatch(r.stderr, /did not say it paused/, 'the task answered the pause');
});

test('the functions carry the names the core\'s tools look for; --connect keeps the token off screens and command lines', () => {
  for (const name of ['set_phorge_users', 'add_phorge_users', 'cancel_phorge_users', 'testing_configure_phorge', 'phorge_build', 'phorge_cli_tool', 'phorge_connect']) {
    assert.match(FUN, new RegExp(`^function ${name}\\(\\) \\{`, 'm'), `${name} is defined`);
  }
  assert.match(FUN, /users=\(owner member reader stranger\);/, 'two members of the project, two accounts outside it');
  assert.match(fn('set_phorge_users'), /printf -v "user_\$\{user\}_mail" '%s' "\$\{user\}@example\.com" ;/);
  assert.match(fn('phorge_site'), /ddev exec "PHORGE_ROOT=\/var\/www\/html\/\$\{PHORGE_CODE\} php \/var\/www\/html\/\$\{PHORGE_FILES\}\/phorge-site\.php \$\*" ;/, 'the site script in the web container, on Phorge\'s classes');
  assert.doesNotMatch(FUN, /ddev stop -y/, 'ddev stop takes no -y');
  const connect = fn('phorge_connect');
  assert.match(connect, /PHORGE_NEW_TOKEN="\$\{token\}" python3/, 'the token reaches the settings writer in its environment only');
  assert.match(connect, /0o600/);
  assert.match(connect, /text = put\(text, 'username', login\)/, 'the account\'s username beside its token');
  assert.doesNotMatch(connect, /echo[^\n]*\$\{token\}/, 'the token is never printed');
  assert.match(connect, /grep -E '\^api-\[a-z0-9\]\{28\}\$'/, 'a Conduit API token: "api-" and 28 letters and digits');
  const testing = fn('testing_configure_phorge');
  assert.match(testing, /registry="\$\{registry\}\$\{user\}\|\$\{!user_name\}\|\$\{!user_password\}\|\$\{!user_fullname\}"/, 'the pack logs in with the username and knows the real name');
  assert.match(testing, /manager: process\.env\.MANAGER \|\| 'owner',/, 'the managing account is a member of the project');
  assert.match(testing, /elif ! \( cd "\$\{project_path\}" && phorge_sample_content > \/dev\/null 2>&1 \) ; then/, 'the sample content, in the project');
  assert.match(fn('phorge_cli_tool'), /echo '\{\}' \| phorge_site tidy ;/);
  assert.match(fn('phorge_cli_tool'), /its daemons: /, 'the tool says whether the daemons run');
  const sample = fn('phorge_sample_content');
  assert.ok(sample.indexOf('phorge_site sample') < sample.indexOf('./bin/search index --type task'), 'the sample tasks are indexed at once, after they are made: a search right after the build finds them');
});

test('the assistant is told how to build, test and connect a site, and what Phorge has', () => {
  const told = assistantContext();
  for (const c of COMMANDS) assert.ok(told.includes(c), `the assistant is told about ${c}`);
  for (const a of AGENTS) assert.ok(told.includes(a), `the assistant is told about ${a}`);
  assert.match(told, /768 MB of free memory/);
  assert.match(told, /--connect <login>/);
  assert.match(told, /@example\.com/);
  assert.match(told, /bin\/storage dump/);
  assert.match(told, /daemons \(phd\)/);
  assert.match(told, /pcntl in its php stack, 1\.0\.52 or later/);
  assert.match(told, /no roles beyond its administrators/);
  assert.match(told, /Phorge's core only: no extension/);
});

test('the docs say container-based, name only what ships, say where the code comes from, and carry no personal value', () => {
  const docs = ['README.md', ...manifest.ai.agents, 'scripts/functions/fun-phorge.sh', 'config/plugin.phorge.settings.yml'];
  for (const f of docs) {
    const src = read(f);
    assert.doesNotMatch(src, /DDEV-only/i, `${f}: the workspace is container-based, DDEV by default`);
    assert.doesNotMatch(src, /\/home\/(?!YOUR_USER)[a-z]/, `${f} carries no personal path`);
    const mails = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/g) || [];
    for (const m of mails) assert.match(m, /@example\.(com|org)$/, `${f}: ${m} is not an example address`);
  }
  const readme = read('README.md');
  for (const c of COMMANDS) assert.ok(readme.includes(c), `the README lists ${c}`);
  const keys = [...read('config/plugin.phorge.settings.yml').matchAll(/^([a-z_]+):/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 13);
  for (const k of keys) assert.ok(readme.includes(`\`${k}\``), `the README describes the setting ${k}`);
  const flat = readme.replace(/\s+/g, ' ');
  assert.match(readme, /https:\/\/github\.com\/phorgeit/, 'where the code comes from');
  assert.match(flat, /commit id is the digest/, 'and how it is checked');
  assert.match(flat, /bin\/storage dump/, 'how Backup and Import work');
  assert.match(flat, /pcntl/, 'what the runtimes need');
  assert.match(flat, /no extension/);
});
