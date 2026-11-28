#!/usr/bin/env bash

# Phorge for the Webship Workspace: build a site of Phorge (the open-source software development platform) on the
# Workspace's php stack from its code at pinned commits, configure it, make its storage, keep its daemons running, put
# the workspace account in as its administrator, add its default accounts and its sample project with its workboard
# and tasks, and wire its step pack into the testing setup.
#
# Placed by `plugins.sh --install phorge` in core/scripts/plugins/phorge/functions/, where bootstrap sources it after the
# core's own functions. Everything runs in containers, never on the host:
#   - DDEV (the default): a php project (Apache, PHP 8.3, MariaDB 11.4) with Phorge in phorge/ (its webroot the
#     document root) and arcanist/ beside it, at https://<name>.ddev.site; DDEV's mail catcher takes the site's mail.
#   - Docker Compose, Podman and Kubernetes (--runtime docker|podman|kubernetes), through the core's runtime layer: the
#     same php stack, at the address the runtime gives it. Phorge's daemons need pcntl, which the runtime layer's php
#     stack has from core 1.0.52 (webship/workspace#999): a core without it is told so before anything is changed.
# Lando and Docksal are not proven yet: asked for one, the builder says so and changes nothing.
# Phorge publishes no image and no tarball of its own: the builder fetches its two repositories (phorge and arcanist,
# from github.com/phorgeit, where its install guide clones them) at the commits this plugin pins, shallow and with
# retries, and checks that each holds the commit it pinned: the commit id is the digest.
# Phorge keeps one database per application (about 60, phabricator_*), which it makes itself: it connects to the
# project's MariaDB as its root. The row's Backup and Import go through this plugin (the core's database hook,
# webship/workspace#937): `bin/storage dump` writes every database of Phorge into one dump, and an import checks the
# dump is whole before it destroys Phorge's databases and loads it.
# The site's accounts and content go through Phorge's own classes in the web container (phorge-site.php): what it
# reads (accounts, passwords) comes on its input, never on a command line. Phorge's core only: no extension is added.
#
# Four names are the ones the core's tools look for:
#   set_phorge_users          the default accounts                     (cmd-tools-add-users.sh <project> phorge)
#   add_phorge_users          make them, in their roles                (the same tool, and --add-users of the builder)
#   cancel_phorge_users       keep them from logging in                (cmd-tools-cancel-users.sh <project> phorge)
#   testing_configure_phorge  the step pack in the testing stack       (cmd-tools-testing.sh <project>)
# And the database hook (webship/workspace#937): phorge_is_project, phorge_export_db, phorge_import_db.

# The step pack a site is tested with, and the release line it is required at.
readonly PHORGE_STEPS_PACKAGE='@webship-js/phorge-steps';
readonly PHORGE_STEPS_VERSION='^2.0.0';

# The code: Phorge 2026.27 with the fixes of its stable branch, at these commits (the commit id is the digest).
readonly PHORGE_RELEASE='2026.27';
readonly PHORGE_COMMIT='d26d0cac53a210adcf4221afc408788b085875af';
readonly ARCANIST_COMMIT='34b8b54e0a01a2622acea78b0b9ca82b45141f98';
readonly PHORGE_REPOSITORIES='https://github.com/phorgeit';

# The sample project the default accounts work in, the folder of a site with the plugin's scripts and the site's own
# values, Phorge's own folder, and its webroot (the site's document root).
readonly PHORGE_PROJECT_NAME='Webship site';
# The tag of the sample content: a project with no workboard, which a sample task carries beside its project.
readonly PHORGE_TAG_NAME='Documentation';
readonly PHORGE_FILES='workspace-phorge';
readonly PHORGE_CODE='phorge';
readonly PHORGE_DOCROOT='phorge/webroot';

# The free memory a build asks for, in MB: Apache and PHP, Phorge's daemons, beside MariaDB.
readonly PHORGE_MEMORY_MB=768;

# The project's PHP and database: Phorge asks for PHP 7.2.25 or 8.0 and later, and MySQL 8.0 or MariaDB 10.5.1 and
# later; the Workspace uses MariaDB, so a site's database is the same on every runtime.
readonly PHORGE_PHP='8.3';
readonly PHORGE_DATABASE='mariadb:11.4';

# The default accounts, the ones a scenario logs in as. Phorge has no roles of its own beyond its administrators: what
# an account may do comes from the policies of a project and its tasks. owner and member are members of the sample
# project, whose members edit its tasks; reader and stranger are not: they read the tasks every account sees, edit
# none, and are refused the task only its members see. Accounts are configuration, made once on the site; a test suite
# never creates or deletes one. The workspace account the builder puts in as the site's administrator with --install is
# not in this list.
function set_phorge_users() {
  users=(owner member reader stranger);
  local user ;
  for user in "${users[@]}" ; do
    printf -v "user_${user}_name" '%s' "${user}" ;
    printf -v "user_${user}_mail" '%s' "${user}@example.com" ;
    printf -v "user_${user}_password" '%s' 'dD.123123ddd' ;
    printf -v "user_${user}_fullname" '%s' "${user^} Test" ;
    printf -v "user_${user}_role" '%s' "${user}" ;
  done
}

# The runtime of the project in this folder, or of a new build (--runtime, else the workspace's setting, else DDEV).
function phorge_runtime() {
  if declare -f runtime_of > /dev/null ; then runtime_of "$@" ; else echo 'ddev' ; fi
}

# The address of the site in this folder (or of a new build named PROJECT_NAME, on DDEV); on another runtime the one
# the runtime gives it.
function phorge_url() {
  if [ "$(phorge_runtime)" != 'ddev' ] && declare -f rt_url > /dev/null ; then rt_url ; return ; fi
  echo "https://${1:-${PROJECT_NAME}}.ddev.site" ;
}

# Is this folder a Phorge site of this plugin? On DDEV the builder leaves .ddev/config.phorge.yaml in it; on another
# runtime the project carries the plugin's claim.
function phorge_is_project() {
  local project_path="${1:-$PWD}" ;
  [ -f "${project_path}/.ddev/config.phorge.yaml" ] && return 0 ;
  if declare -f rt_is_platform > /dev/null ; then rt_is_platform "${project_path}" phorge ; return $? ; fi
  return 1 ;
}

# Go to the project a tool was asked about, or say why not.
function phorge_enter_project() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}";
  if [ ! -d "${project_path}" ] ; then
    echo "No project ${PROJECT_NAME} in ${WORKSPACE_ROOT}/${doc_name}." ;
    return 1 ;
  fi
  if ! phorge_is_project "${project_path}" ; then
    echo "${doc_name}/${PROJECT_NAME} is not a Phorge site of this plugin." ;
    return 1 ;
  fi
  phorge_refresh_files "${project_path}" || return 1 ;
  cd "${project_path}" || return 1 ;
}

# The site's copies of the plugin's scripts (workspace-phorge/), brought up to the installed plugin's, so a plugin
# updated with --install reaches the sites built before it. The site's own values (workspace-phorge/env) stay.
function phorge_refresh_files() {
  local project_path="$1" from="${WORKSPACE_SCRIPTS}/plugins/phorge" f ;
  [ -d "${project_path}/${PHORGE_FILES}" ] || return 0 ;
  for f in phorge-site.php phorge-phd.sh ; do
    if [ -f "${from}/${f}" ] && ! cmp -s "${from}/${f}" "${project_path}/${PHORGE_FILES}/${f}" ; then
      # A new file in the place of the old one: the running task (bash reads its script as it goes) keeps its own.
      cp "${from}/${f}" "${project_path}/${PHORGE_FILES}/${f}.new" && mv -f "${project_path}/${PHORGE_FILES}/${f}.new" "${project_path}/${PHORGE_FILES}/${f}" || return 1 ;
    fi
  done
}

# A value of the site's own values (workspace-phorge/env), never printed by the tools: PHORGE_URL.
function phorge_setting() {
  sed -n "s/^$1=\\(.*\\)\$/\\1/p" "${2:-.}/${PHORGE_FILES}/env" 2>/dev/null | head -n 1 ;
}

# The free memory of this machine, in MB (what the kernel says is available).
function phorge_free_memory() {
  awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null ;
}

# Phorge's two repositories at the pinned commits, into the project's phorge/ and arcanist/: a shallow fetch of each
# commit, tried five times, then the commit checked out and checked. Nothing else of their history is fetched.
function phorge_fetch() {
  local project_path="$1" pair repo sha i ;
  for pair in "phorge ${PHORGE_COMMIT}" "arcanist ${ARCANIST_COMMIT}" ; do
    repo="${pair% *}" ; sha="${pair#* }" ;
    rm -rf "${project_path:?}/${repo}" ;
    mkdir -p "${project_path}/${repo}" || return 1 ;
    (
      cd "${project_path}/${repo}" || exit 1 ;
      git init -q && git remote add origin "${PHORGE_REPOSITORIES}/${repo}.git" || exit 1 ;
      for i in 1 2 3 4 5 ; do
        git fetch -q --depth 1 origin "${sha}" && break ;
        [ "${i}" = 5 ] && { echo "${repo} could not be fetched from ${PHORGE_REPOSITORIES}/${repo}.git." ; exit 1 ; } ;
        sleep 5 ;
      done
      git checkout -q FETCH_HEAD || exit 1 ;
      if [ "$(git rev-parse HEAD)" != "${sha}" ] ; then
        echo "${repo} is not at the commit this plugin pins (${sha}): nothing is built from it." ;
        exit 1 ;
      fi
    ) || return 1 ;
  done
}

# The project's own files: the plugin's scripts, the rewrite of Phorge's webroot, its PHP settings and its daemons as
# the project's task (the core's rt_php_ini and rt_daemon, on every runtime), and on DDEV the claim
# (.ddev/config.phorge.yaml) and the settings Phorge's checks ask of MariaDB; on another runtime the plugin's claim.
function phorge_write_config() {
  local project_path="$1" runtime="${2:-ddev}" ;
  local from="${WORKSPACE_SCRIPTS}/plugins/phorge" f ;
  for f in phorge-site.php phorge-phd.sh ; do
    [ -f "${from}/${f}" ] || { echo "${f} is not in ${from}: install the plugin (plugins.sh --install phorge)." ; return 1 ; } ;
  done
  mkdir -p "${project_path}/${PHORGE_FILES}" || return 1 ;
  cp "${from}/phorge-site.php" "${from}/phorge-phd.sh" "${project_path}/${PHORGE_FILES}/" || return 1 ;
  # Every request that is no file of the webroot goes to Phorge's index.php, with its path.
  printf '%s\n' '# Written by the Phorge builder of the Webship Workspace: every request that is no file goes to Phorge.' \
    'RewriteEngine on' 'RewriteCond %{REQUEST_FILENAME} !-f' 'RewriteRule ^(.*)$ /index.php?__path__=/$1 [B,L,QSA]' \
    > "${project_path}/${PHORGE_DOCROOT}/.htaccess" || return 1 ;
  ( cd "${project_path}" && printf '%s\n' 'post_max_size = 32M' 'date.timezone = UTC' | rt_php_ini phorge ) || return 1 ;
  ( cd "${project_path}" && rt_daemon phd "bash /var/www/html/${PHORGE_FILES}/phorge-phd.sh" ) || return 1 ;
  if [ "${runtime}" != 'ddev' ] ; then
    ( cd "${project_path}" && rt_claim phorge ) || return 1 ;
    return 0 ;
  fi
  mkdir -p "${project_path}/.ddev/mysql" || return 1 ;
  printf '%s\n' '# Written by the Phorge builder of the Webship Workspace: what Phorge'"'"'s setup checks ask of MySQL.' \
    '[mysqld]' 'sql_mode=STRICT_ALL_TABLES' 'max_allowed_packet=33554432' 'local_infile=0' > "${project_path}/.ddev/mysql/phorge.cnf" || return 1 ;
  cat > "${project_path}/.ddev/config.phorge.yaml" <<YAMLEOF
# Phorge in this project: its code in ../${PHORGE_CODE} and ../arcanist, the site's own values in ../${PHORGE_FILES}/env.
# Written by the Phorge builder of the workspace; build again rather than editing.
web_environment:
  - PHORGE_ROOT=/var/www/html/${PHORGE_CODE}
YAMLEOF
}

# The site's own values (workspace-phorge/env, which only you can read): its release, its commits and its address.
function phorge_write_env() {
  local project_path="$1" base_url="$2" ;
  ( umask 077 && cat > "${project_path}/${PHORGE_FILES}/env" <<ENVEOF
# The values of this Phorge site, made by the Phorge builder of the workspace.
PHORGE_RELEASE=${PHORGE_RELEASE}
PHORGE_COMMIT=${PHORGE_COMMIT}
ARCANIST_COMMIT=${ARCANIST_COMMIT}
PHORGE_URL=${base_url}
ENVEOF
  ) ;
}

# Run a command line in the web container, in Phorge's folder; what is piped in reaches it.
function phorge_exec() {
  ddev exec "cd /var/www/html/${PHORGE_CODE} && ${1}" ;
}

# Phorge answers only on its own address (its base URI): asked inside the web container, its host goes with the
# request (an address with a port is the container's own, on the runtimes; a DDEV host is Apache's port 80).
function phorge_probe() {
  local base host ; base="$(phorge_setting PHORGE_URL)" ; host="${base#*://}" ; host="${host%%/*}" ;
  if [[ "${host}" == *:* ]] ; then
    ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' http://${host}/status/" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 ;
  else
    ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' -H 'Host: ${host}' http://127.0.0.1/status/" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 ;
  fi
}

# Wait until the site answers, in the project's folder: up to five minutes.
function phorge_wait() {
  local attempt code="" ;
  for attempt in $(seq 1 100) ; do
    code="$(phorge_probe)" ;
    [ "${code}" = '200' ] && return 0 ;
    sleep 3 ;
  done
  echo "Phorge did not answer (its status page: ${code:-none}); the end of the web server's log:" ;
  ddev logs --tail 40 < /dev/null 2>/dev/null ;
  return 1 ;
}

# Run verbs of phorge-site.php (auth, admin, project, accounts, token, sample, cancel, counts, list, tidy) with Phorge's
# own classes in the web container. A payload (accounts, passwords) travels on the input, never on a command line.
function phorge_site() {
  ddev exec "PHORGE_ROOT=/var/www/html/${PHORGE_CODE} php /var/www/html/${PHORGE_FILES}/phorge-site.php $*" ;
}

# Phorge's configuration (bin/config, in its own conf/local/local.json): the project's MariaDB as its root, the site's
# address, mail to the stack's mail catcher; then its storage (bin/storage upgrade: its databases and their schema).
function phorge_configure() {
  local base_url="$1" mailers ;
  mailers='[{"key":"workspace","type":"smtp","options":{"host":"127.0.0.1","port":1025}}]' ;
  [ "$(phorge_runtime)" = 'ddev' ] || mailers='[{"key":"workspace","type":"smtp","options":{"host":"mail","port":1025}}]' ;
  phorge_exec "./bin/config set mysql.host db && ./bin/config set mysql.user root && ./bin/config set mysql.pass root \
    && ./bin/config set phabricator.base-uri '${base_url%/}/' && ./bin/config set cluster.mailers '${mailers}' \
    && ./bin/config set pygments.enabled false" < /dev/null > /dev/null 2>&1 || { echo "Phorge's configuration could not be written." ; return 1 ; } ;
  phorge_exec "./bin/storage upgrade --force" < /dev/null > /dev/null 2>&1 || { echo "Phorge's storage could not be made (bin/storage upgrade)." ; return 1 ; } ;
}

# The release the site runs, as the builder wrote it (workspace-phorge/env).
function phorge_version() {
  echo "$(phorge_setting PHORGE_RELEASE "${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}") ($(phorge_setting PHORGE_COMMIT "${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" | cut -c1-12))" ;
}

# The JSON of the workspace account, for phorge-site.php: built in Python from the environment, so a password never
# reaches a command line.
function phorge_json_admin() {
  PHORGE_NAME="$1" PHORGE_PASSWORD="$2" PHORGE_MAIL="$3" PHORGE_REALNAME="$4" python3 -c '
import json, os
print(json.dumps({"name": os.environ["PHORGE_NAME"], "password": os.environ["PHORGE_PASSWORD"],
      "email": os.environ["PHORGE_MAIL"], "realname": os.environ["PHORGE_REALNAME"]}))' ;
}

# The default accounts (set_phorge_users) as the JSON of the accounts verb: rows travel in PHORGE_ROWS.
function phorge_json_accounts() {
  local user user_name user_mail user_password user_fullname user_role rows="" ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail"; user_password="user_${user}_password";
    user_fullname="user_${user}_fullname"; user_role="user_${user}_role";
    rows="${rows}${!user_name}"$'\x1f'"${!user_mail}"$'\x1f'"${!user_password}"$'\x1f'"${!user_fullname}"$'\x1f'"${!user_role}"$'\x1e' ;
  done
  PHORGE_ROWS="${rows}" PHORGE_PROJECT="${PHORGE_PROJECT_NAME}" python3 -c '
import json, os
accounts = []
for line in os.environ["PHORGE_ROWS"].split("\x1e"):
    if line:
        name, mail, password, realname, role = line.split("\x1f")
        accounts.append({"name": name, "email": mail, "password": password, "realname": realname, "role": role})
print(json.dumps({"project": os.environ["PHORGE_PROJECT"], "accounts": accounts}))' ;
}

# The sample project: its workboard's columns after the Backlog Phorge makes.
function phorge_json_project() {
  PHORGE_PROJECT="${PHORGE_PROJECT_NAME}" python3 -c '
import json, os
print(json.dumps({"name": os.environ["PHORGE_PROJECT"], "description": "The project the scenarios work on.",
      "columns": ["In Progress", "Done"]}))' ;
}

# The tag of the sample content: seen by every account, which any of them can put on a task they may edit.
function phorge_json_tag() {
  PHORGE_TAG="${PHORGE_TAG_NAME}" python3 -c '
import json, os
print(json.dumps({"name": os.environ["PHORGE_TAG"], "description": "A tag for the tasks about documentation.", "workboard": False}))' ;
}

# The sample content: the tag, then the sample tasks, then their search index, at once and in this process (the daemons
# would write it a moment later: a search right after the build finds them).
function phorge_sample_content() {
  phorge_json_tag | phorge_site project > /dev/null || { echo "The tag ${PHORGE_TAG_NAME} could not be made." ; return 1 ; } ;
  phorge_json_sample | phorge_site sample || return 1 ;
  phorge_exec "./bin/search index --type task" < /dev/null > /dev/null 2>&1 || echo "The search index of the sample tasks is left to the daemons." ;
}

# The sample tasks: made by the default accounts in the sample project, on its workboard, at several points of their
# work (open in Backlog and In Progress, resolved, one only the members see), with an assignee, subscribers, a tag and
# comments.
function phorge_json_sample() {
  PHORGE_PROJECT="${PHORGE_PROJECT_NAME}" PHORGE_TAG="${PHORGE_TAG_NAME}" python3 -c '
import json, os
tasks = [
    {"title": "The greeting script says Helo instead of Hello", "description": "`greeting.sh` prints **Helo** where it should print **Hello**.",
     "author": "owner", "priority": "high", "owner": "member", "subscribers": ["owner", "member"], "column": "In Progress",
     "comments": [{"author": "owner", "text": "Seen on the test site: the greeting prints Helo."}]},
    {"title": "The usage line spells greeting as greting", "description": "`greeting.sh --help` says greting.",
     "author": "member", "priority": "normal", "column": "Backlog", "tags": [os.environ["PHORGE_TAG"]]},
    {"title": "The greeting script ends without a newline", "description": "The last line of the output has no newline.",
     "author": "owner", "priority": "low", "owner": "owner", "column": "Done", "status": "resolved",
     "comments": [{"author": "member", "text": "Checked: the output ends with a newline now."}]},
    {"title": "The release checklist of the greeting", "description": "Only the members of the project see this task.",
     "author": "owner", "priority": "normal", "restricted": True, "column": "Backlog"},
]
print(json.dumps({"project": os.environ["PHORGE_PROJECT"], "tasks": tasks}))' ;
}

# Build a Phorge site from nothing: the project, Phorge's code, its configuration and storage, and its daemons; with
# --install the password provider and the workspace account as its administrator; with --add-users the default
# accounts and the sample project with its workboard; with --sample-content its tasks.
function phorge_build() {
  trim_project_name ;
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  local runtime ; runtime="$(cd "${WORKSPACE_ROOT}/${doc_name}" && phorge_runtime)" ;

  case "${runtime}" in
    ddev|docker|podman|kubernetes) ;;
    *) echo "Phorge builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed." ; exit 1 ;;
  esac
  if [ "${runtime}" != 'ddev' ] && ! declare -f rt_claim > /dev/null ; then
    echo "--runtime ${runtime} needs a Webship Workspace whose runtimes know a platform's projects (rt_claim): update the workspace, or build on DDEV. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${runtime}" != 'ddev' ] && ! grep -qs 'docker-php-ext-install[^#]*\bpcntl\b' "${WORKSPACE_ROOT}/core/config/runtimes/php/Dockerfile" ; then
    echo "--runtime ${runtime} needs a Webship Workspace whose php stack has pcntl, which Phorge's daemons need (core 1.0.52, webship/workspace#999): update the workspace, or build on DDEV. Nothing was changed." ;
    exit 1 ;
  fi
  if ! declare -f rt_daemon > /dev/null || ! declare -f rt_php_ini > /dev/null ; then
    echo "Phorge needs a Webship Workspace that runs a project's own task beside its web server (rt_daemon, rt_php_ini: webship/workspace#825): update the workspace. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${ADD_USERS}" == 'yes' ] && [ "${INSTALL}" != 'yes' ] ; then
    echo "--add-users needs --install: the default accounts go into the site --install sets up." ;
    exit 1 ;
  fi
  if [ "${SAMPLE_CONTENT}" == 'yes' ] && [ "${ADD_USERS}" != 'yes' ] ; then
    echo "--sample-content needs --add-users: the sample tasks are made by the default accounts." ;
    exit 1 ;
  fi
  if [ ${#PROJECT_NAME} -gt 40 ] || ! [[ "${PROJECT_NAME}" =~ ^[a-z0-9][a-z0-9-]*$ ]] ; then
    echo "The project name ${PROJECT_NAME} must be small letters, digits and dashes (its address and its containers take it). Nothing was changed." ;
    exit 1 ;
  fi
  local free ; free="$(phorge_free_memory)" ;
  if [ -n "${free}" ] && [ "${free}" -lt "${PHORGE_MEMORY_MB}" ] ; then
    echo "Phorge needs about ${PHORGE_MEMORY_MB} MB of free memory (Apache and PHP, its daemons, and MariaDB); this machine has ${free} MB available now. Stop a site you do not need, then build again. Nothing was changed." ;
    exit 1 ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name} || exit 1 ;

  # A project of the same name goes first, with its containers and its volumes (Phorge's databases).
  drop_database ;
  rm -rf "${PROJECT_NAME:?}" ;
  mkdir -p "${PROJECT_NAME}" ;
  cd "${project_path}" || exit 1 ;

  echo "Fetching Phorge ${PHORGE_RELEASE} (phorge ${PHORGE_COMMIT:0:12}, arcanist ${ARCANIST_COMMIT:0:12}) from ${PHORGE_REPOSITORIES}." ;
  phorge_fetch "${project_path}" || exit 1 ;
  if [ "${runtime}" = 'ddev' ] ; then
    ddev config --project-type=php --docroot=${PHORGE_DOCROOT} --php-version=${PHORGE_PHP} --webserver-type=apache-fpm \
      --project-name=${PROJECT_NAME} --database=${PHORGE_DATABASE} --nodejs-version=$(ddev_nodejs_version) < /dev/null || exit 1 ;
  else
    # The runtime's own project: Docker Compose, Podman or Kubernetes, through the runtime layer: its php stack.
    ddev config --project-type=php --docroot=${PHORGE_DOCROOT} --php-version=${PHORGE_PHP} --project-name=${PROJECT_NAME} \
      --database=${PHORGE_DATABASE} --auto < /dev/null || exit 1 ;
  fi
  phorge_write_config "${project_path}" "${runtime}" || exit 1 ;
  # The address once the runtime has given the project its port.
  local base_url ; base_url="$(phorge_url)" ;
  phorge_write_env "${project_path}" "${base_url}" || exit 1 ;

  echo "Starting the project on PHP ${PHORGE_PHP} and $(echo "${PHORGE_DATABASE}" | sed 's/^mariadb:/MariaDB /')." ;
  ddev_up start -y < /dev/null || exit 1 ;
  echo "Configuring Phorge and making its storage (bin/storage upgrade)." ;
  phorge_configure "${base_url}" || exit 1 ;
  # Its daemons read the configuration when they start: started again now that it is written.
  ddev restart < /dev/null > /dev/null 2>&1 ;
  phorge_wait || exit 1 ;

  if [ "${INSTALL}" == 'yes' ] ; then
    echo "Setting Phorge up: the username and password provider, and the workspace account as its administrator." ;
    echo '{}' | phorge_site auth || { echo "Phorge's password provider could not be made." ; exit 1 ; } ;
    phorge_json_admin "${account_name}" "${account_pass}" "${account_mail:-${account_name}@example.com}" "${account_name^} Workspace" \
      | phorge_site admin || { echo "The workspace account could not be made." ; exit 1 ; } ;
    # The authentication providers locked (bin/auth lock): they change from the command line only.
    phorge_exec "./bin/auth lock" < /dev/null > /dev/null 2>&1 ;
    phorge_json_project | phorge_site project || { echo "The sample project could not be made." ; exit 1 ; } ;
    if [ "${ADD_USERS}" == 'yes' ] ; then
      set_phorge_users ;
      add_phorge_users || exit 1 ;
      cd "${project_path}" || exit 1 ;
      if [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
        echo "Adding the sample content: the tasks of ${PHORGE_PROJECT_NAME} on its workboard, with an assignee, subscribers, the tag ${PHORGE_TAG_NAME} and comments." ;
        phorge_sample_content || exit 1 ;
      fi
      users=() ;
    fi
    echo "${doc_name} ${PROJECT_NAME} has been installed: Phorge $(phorge_version).";
    echo "The site: ${base_url}" ;
    echo "The workspace account logs in as ${account_name}, the site's administrator; sign-up is off: an administrator makes the accounts." ;
  else
    echo "${doc_name} ${PROJECT_NAME} is ready at ${base_url}: Phorge asks its first visitor to make the administrator's account." ;
    echo "Build it again with --install (and --add-users) for the workspace account as its administrator and the default accounts.";
  fi

  if [ "${LAUNCH}" == 'yes' ] ; then
    ddev launch ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name};
}

# Make the default accounts, or give them back their names, passwords and roles: owner and member in the sample
# project, reader and stranger not. The list is loaded by the caller (set_phorge_users): the core's add_users, the
# builder, the tool.
function add_phorge_users() {
  phorge_enter_project || return 1 ;
  local user user_name user_mail user_password user_role ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_role="user_${user}_role";
    echo " ---------------------------------------------------------------- ";
    echo "      User name: ${!user_name}";
    echo "      User mail: ${!user_mail}";
    echo "  User password: ${!user_password}";
    echo "      User role: ${!user_role}";
    echo " ================================================================= ";
  done
  phorge_json_project | phorge_site project > /dev/null \
    && phorge_json_accounts | phorge_site accounts > /dev/null ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Keep the default accounts from logging in (their work stays), never the workspace account.
function cancel_phorge_users() {
  phorge_enter_project || return 1 ;
  local user user_name user_mail names=() ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail";
    echo " ---------------------------------------------------------------- ";
    echo "      User name: ${!user_name}";
    echo "      User mail: ${!user_mail}";
    echo " ================================================================= ";
    names+=("${!user_name}") ;
  done
  python3 -c 'import json, sys; print(json.dumps({"accounts": sys.argv[1:]}))' "${names[@]}" | phorge_site cancel ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Point the dashboard's Phorge (core/config/plugin.phorge.settings.yml) at this site, as an account of it: a new Conduit
# API token of that account (made by Phorge's own code in the web container, in the place of its earlier one of the
# same name) goes into the settings file, which only you can read, never on a screen or in a log; with it the account's
# username and the site's address, and the sample project as the default one when none was set.
function phorge_connect() {
  local login="$1" settings="${WORKSPACE_CONFIG}/plugin.phorge.settings.yml" out token url ;
  if ! [[ "${login}" =~ ^[A-Za-z0-9._-]+$ ]] ; then echo "--connect takes the username of an account of the site." ; return 1 ; fi
  if [ ! -f "${settings}" ] ; then echo "No ${settings}: install the plugin first (plugins.sh --install phorge)." ; return 1 ; fi
  out="$(python3 -c 'import json, sys; print(json.dumps({"user": sys.argv[1], "name": "Webship Workspace"}))' "${login}" | phorge_site token 2>/dev/null)" ;
  token="$(printf '%s\n' "${out}" | tr -d '\r' | grep -E '^api-[a-z0-9]{28}$' | tail -n 1)" ;
  out='' ;
  if [ -z "${token}" ] ; then echo "No token could be made for ${login} (is it an active account of the site?)." ; return 1 ; fi
  url="$(phorge_url)" ;
  PHORGE_NEW_TOKEN="${token}" python3 - "${settings}" "${url}" "${login}" "${PHORGE_PROJECT_NAME}" <<'PYEOF' || return 1
import os, re, sys
path, url, login, scope = sys.argv[1:5]
token = os.environ['PHORGE_NEW_TOKEN']
text = open(path).read()
def put(text, key, value):
    line = '%s: %s' % (key, value)
    if re.search(r'^%s:.*$' % key, text, re.M):
        return re.sub(r'^%s:.*$' % key, lambda m: line, text, count=1, flags=re.M)
    return text.rstrip('\n') + '\n' + line + '\n'
text = put(text, 'url', url)
text = put(text, 'username', login)
text = put(text, 'token', token)
if not re.search(r'^default_scope:[ \t]*[^ \t\n"]', text, re.M) and not re.search(r'^default_scope:[ \t]*"[^"]', text, re.M):
    text = put(text, 'default_scope', '"%s"' % scope)
fd = os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f:
    f.write(text)
os.replace(path + '.new', path)
PYEOF
  token='' ;
  echo "The dashboard reads the tasks of ${url} as ${login} now: a new Conduit API token of that account is in ${settings} (not shown here, its earlier one ended), and ${PHORGE_PROJECT_NAME} is the default project when none was set." ;
}

# What the project's task last said of Phorge's daemons (workspace-phorge/phd.state, in the project's folder): they may
# run in a container of their own, which the tools cannot reach. A word older than a minute and a half says the task is
# not running.
function phorge_daemons() {
  local line word when age said ;
  line="$(head -n 1 "${PHORGE_FILES}/phd.state" 2>/dev/null)" ;
  [ -n "${line}" ] || { echo "the project's task has said nothing yet (is the project running?)" ; return 1 ; } ;
  word="${line% *}" ; when="${line##* }" ;
  age=$(( $(date -u +%s) - $(date -u -d "${when}" +%s 2>/dev/null || echo 0) )) ;
  case "${word}" in
    running\ *) said="running (${word#running } process(es), checked ${age} s ago)" ;;
    waiting) said="not started yet: Phorge's storage is not ready (checked ${age} s ago)" ;;
    paused) said="paused for an import" ;;
    stopped) said="stopped, with the project" ;;
    *) said="${line}" ;;
  esac
  if [ "${word}" != stopped ] && [ "${age}" -gt 90 ] ; then
    said="${said}; the project's task has said nothing for ${age} s: is the project running?" ;
  fi
  echo "${said}" ;
}

# The tool of a site: what it is, its accounts, its counts; or one of its jobs.
function phorge_cli_tool() {
  trim_project_name ;
  phorge_enter_project || exit 1 ;

  [ "$(phorge_probe)" = '200' ] || ddev start -y < /dev/null || exit 1 ;
  phorge_wait > /dev/null || { echo "Phorge of ${PROJECT_NAME} does not answer; start it again (ddev restart in ${doc_name}/${PROJECT_NAME})." ; exit 1 ; } ;

  set_phorge_users ;
  if [ "${ADD_USERS}" == 'yes' ] ; then
    add_phorge_users ;
  elif [ "${CANCEL_USERS}" == 'yes' ] ; then
    cancel_phorge_users ;
  elif [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
    phorge_sample_content ;
  elif [ "${TIDY}" == 'yes' ] ; then
    # What a test run that was stopped half way left: its tasks ("Webship test …") and the projects a test made.
    echo '{}' | phorge_site tidy ;
  elif [ "${CONNECT}" != '_none_' ] ; then
    phorge_connect "${CONNECT}" ;
  else
    echo "${doc_name}/${PROJECT_NAME}: Phorge $(phorge_version)" ;
    echo "  the site:  $(phorge_url)" ;
    echo "  its daemons: $(phorge_daemons)" ;
    echo "  its counts: $(echo '{}' | phorge_site counts 2>/dev/null | tr -d '\r' | tail -n 1)" ;
    echo "" ;
    echo '{}' | phorge_site list ;
  fi
  cd ${WORKSPACE_ROOT}/${doc_name};
}

# The database hook (webship/workspace#937): Phorge's databases (phabricator_*), not the stack's `db`, are the site's
# data. An export is Phorge's own dump of all of them (bin/storage dump), in the project's folder then moved to the
# file asked for; an import checks the dump is whole (gzip, and mysqldump's last line) and Phorge's, pauses the daemons
# (phd.pause, which the project's task answers with phd.paused), destroys Phorge's databases (bin/storage destroy),
# loads the dump, brings the schema up (bin/storage upgrade) and lifts the pause.
function phorge_db_extension() { echo '.sql.gz' ; }

function phorge_export_db() {
  local file="$1" tmp=".phorge-dump-$$.sql.gz" ;
  rm -f "${tmp}" ;
  # Phorge's dump calls mysqldump with "--" before each database's tables. The php stack of core 1.0.52 puts a wrapper
  # in /usr/local/bin that adds --skip-ssl after every argument, which mysqldump then takes for a table
  # (webship/workspace#1007); the client itself reads skip-ssl from the stack's option file, so the dump calls it, from
  # /usr/bin, until a core release has the wrappers fixed.
  phorge_exec "PATH=/usr/bin:/bin:\${PATH} ./bin/storage dump --compress --output /var/www/html/${tmp} --overwrite" < /dev/null > /dev/null 2>&1 \
    || { rm -f "${tmp}" ; echo "Phorge's dump could not be written (bin/storage dump)." >&2 ; return 1 ; } ;
  gzip -t "${tmp}" 2>/dev/null || { rm -f "${tmp}" ; echo "Phorge's dump is not a whole gzip file." >&2 ; return 1 ; } ;
  mkdir -p "$(dirname "${file}")" && mv "${tmp}" "${file}" || { rm -f "${tmp}" ; return 1 ; } ;
  echo "Wrote Phorge's databases to ${file}." ;
}

function phorge_import_db() {
  local file="$1" tmp=".phorge-import-$$.sql.gz" pause="${PHORGE_FILES}/phd.pause" paused="${PHORGE_FILES}/phd.paused" i ;
  [ -f "${file}" ] || { echo "No dump ${file}." >&2 ; return 1 ; } ;
  if ! gzip -t "${file}" 2>/dev/null || ! gzip -dc "${file}" 2>/dev/null | tail -n 1 | grep -q '^-- Dump completed' ; then
    echo "${file} is not a whole dump (gzip, and mysqldump's last line): nothing was changed." >&2 ;
    return 1 ;
  fi
  if ! gzip -dc "${file}" 2>/dev/null | head -c 1048576 | grep -q 'CREATE DATABASE[^;]*`phabricator_' ; then
    echo "${file} holds no database of Phorge's (phabricator_*): nothing was changed." >&2 ;
    return 1 ;
  fi
  cp "${file}" "${tmp}" || return 1 ;
  echo "Replacing Phorge's databases with ${file##*/}." ;
  # The daemons may run in a container of their own: the project's task stops them when phd.pause is there, and says
  # so with phd.paused (up to a minute). Where they share the web container (DDEV), they are stopped here too.
  rm -f "${paused}" ; : > "${pause}" ;
  for i in $(seq 1 30) ; do [ -e "${paused}" ] && break ; sleep 2 ; done
  [ -e "${paused}" ] || echo "The project's task did not say it paused the daemons; going on." >&2 ;
  phorge_exec "./bin/phd stop" < /dev/null > /dev/null 2>&1 ;
  if ! phorge_exec "./bin/storage destroy --force" < /dev/null > /dev/null 2>&1 ; then
    rm -f "${tmp}" "${pause}" ; echo "Phorge's databases could not be removed." >&2 ; return 1 ;
  fi
  ddev exec "gzip -dc /var/www/html/${tmp} | mysql -h db -uroot -proot" < /dev/null > /dev/null 2>&1 ; local rc=$? ;
  rm -f "${tmp}" ;
  [ "${rc}" -eq 0 ] || { rm -f "${pause}" ; echo "The dump could not be loaded." >&2 ; return 1 ; } ;
  phorge_exec "./bin/storage upgrade --force" < /dev/null > /dev/null 2>&1 ;
  # The pause lifted: the project's task starts the daemons again.
  rm -f "${pause}" ;
  for i in $(seq 1 30) ; do [ -e "${paused}" ] || break ; sleep 2 ; done
  echo "Imported ${file##*/}." ;
}

# The step pack in the testing setup of a Phorge site: the pack, the users registry (each account by its username,
# known by its real name), the managing account (owner) and the project of the steps; a first feature; and the site's
# default accounts and sample content made sure of.
function testing_configure_phorge() {
  local project_path="$1";
  phorge_is_project "${project_path}" || return 0 ;
  if [ ! -f "${project_path}/cucumber.js" ] || [ ! -f "${project_path}/package.json" ] ; then
    echo "  Phorge: cucumber.js is not here yet — run the testing setup again once webship-js is scaffolded." ;
    return 1 ;
  fi

  echo "Adding the Phorge step pack (${PHORGE_STEPS_PACKAGE} ${PHORGE_STEPS_VERSION}).";
  set_phorge_users ;
  local registry="" user user_name user_password user_fullname ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_password="user_${user}_password"; user_fullname="user_${user}_fullname";
    registry="${registry}${user}|${!user_name}|${!user_password}|${!user_fullname}"$'\n' ;
  done

  local address ;
  address="$(cd "${project_path}" && phorge_setting PHORGE_URL)" ;

  python3 - "${project_path}" "${PHORGE_STEPS_PACKAGE}" "${PHORGE_STEPS_VERSION}" 'PHORGE' "${registry}" "${address}" "${PHORGE_PROJECT_NAME}" <<'PYEOF' || return 1
import json, re, sys

project, pack, version, prefix, registry, address, sample = sys.argv[1:8]

pkg_file = project + '/package.json'
pkg = json.load(open(pkg_file))
if pack not in pkg.get('dependencies', {}) and pack not in pkg.get('devDependencies', {}):
    pkg.setdefault('devDependencies', {})[pack] = version
    open(pkg_file, 'w').write(json.dumps(pkg, indent=4) + '\n')
    print('  package.json: %s %s' % (pack, version))

cucumber_file = project + '/cucumber.js'
src = open(cucumber_file).read()
before = src

if ('node_modules/%s/' % pack) not in src:
    line = "'node_modules/%s/tests/step-definitions/**/*.js'," % pack
    core = re.search(r"^([ \t]*)'node_modules/webship-js/tests/step-definitions/[^']*',.*$", src, re.M)
    opening = re.search(r"^([ \t]*)require:[ \t]*\[[ \t]*$", src, re.M)
    if core:
        src = src[:core.end()] + '\n' + core.group(1) + line + src[core.end():]
    elif opening:
        src = src[:opening.end()] + '\n' + opening.group(1) + '  ' + line + src[opening.end():]
    else:
        sys.exit("  cucumber.js has no require list this can add to. Add this line to it:\n    " + line)
    print('  cucumber.js: the step definitions of %s' % pack)

if not re.search(r"^[ \t]*tags:", src, re.M):
    default = re.search(r"^([ \t]*)default:[ \t]*\{[ \t]*$", src, re.M)
    if default:
        pad = default.group(1) + '  '
        block = [
            pad + "// The pack's assertions that must fail are no part of a normal run.",
            pad + "tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',",
        ]
        src = src[:default.end()] + '\n' + '\n'.join(block) + src[default.end():]
        print('  cucumber.js: the tags that keep the assertions that must fail out of a normal run')

world = re.search(r"^([ \t]*)worldParameters:[ \t]*\{[ \t]*$", src, re.M)
if not world:
    sys.exit("  cucumber.js has no worldParameters block to add the users registry to.")
pad = world.group(1) + '  '
additions = []
if not re.search(r"^[ \t]*manager:", src, re.M):
    additions += [
        pad + "// The account that prepares and removes test content through the site's API: a member of the project.",
        pad + "manager: process.env.MANAGER || 'owner',",
    ]
if not re.search(r"^[ \t]*project:", src, re.M):
    additions += [
        pad + "// The project the steps work in when they name none (its name).",
        pad + "project: process.env.PROJECT || '%s'," % sample,
    ]
if not re.search(r"^[ \t]*users:[ \t]*\{", src, re.M):
    rows = [r.split('|') for r in registry.splitlines() if r.strip()]
    additions += [
        pad + "// The users registry: a handle a scenario reads, mapped to an account of the site (the default accounts:",
        pad + "// cmd-tools-phorge-cli.sh --add-users). Override one with %s_<HANDLE>_USER and %s_<HANDLE>_PASSWORD." % (prefix, prefix),
        pad + "users: {",
    ]
    for handle, login, password, display in rows:
        env = '%s_%s' % (prefix, handle.upper())
        additions.append(pad + "  %s: { username: process.env.%s_USER || '%s', password: process.env.%s_PASSWORD || '%s', name: '%s' }," % (handle, env, login, env, password, display))
    additions.append(pad + "},")
    print('  cucumber.js: the users registry (%s)' % ', '.join(r[0] for r in rows))
if additions:
    src = src[:world.end()] + '\n' + '\n'.join(additions) + src[world.end():]
    print('  cucumber.js: the managing account and the project of the steps')

placeholder = "process.env.LAUNCH_URL || 'http://localhost:8080'"
if placeholder in src and address:
    src = src.replace(placeholder, "process.env.LAUNCH_URL || '%s'" % address.rstrip('/'))
    print('  cucumber.js: the address of the site (%s)' % address.rstrip('/'))

if src != before:
    open(cucumber_file, 'w').write(src)
PYEOF

  local feature="${WORKSPACE_SCRIPTS}/plugins/phorge/site.feature" ;
  if [ -f "${feature}" ] && [ ! -f "${project_path}/tests/features/site.feature" ] ; then
    mkdir -p "${project_path}/tests/features" && cp "${feature}" "${project_path}/tests/features/site.feature" \
      && echo "  tests/features/site.feature: a first feature for the tasks of the sample project" ;
  fi

  if ! ( cd "${project_path}" && phorge_wait > /dev/null 2>&1 ) ; then
    echo "  Phorge does not answer: is the site running (ddev start in ${project_path})? The default accounts and the sample content were not checked." ;
  elif ! ( cd "${project_path}" && add_phorge_users > /dev/null 2>&1 ) ; then
    echo "  The default accounts could not be written (bash cmd-tools-phorge-cli.sh <site> --add-users says why)." ;
  elif ! ( cd "${project_path}" && phorge_sample_content > /dev/null 2>&1 ) ; then
    echo "  The sample content could not be written (bash cmd-tools-phorge-cli.sh <site> --sample-content says why)." ;
  else
    echo "  the default accounts and the sample content are on the site (${users[*]})" ;
  fi
}
