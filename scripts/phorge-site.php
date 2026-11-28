<?php
# Written by the Webship Workspace's Phorge plugin (webship/workspace-phorge): the site's password provider, its
# accounts, its API token, its sample project with its workboard and its sample tasks, through Phorge's own classes and
# transactions, in the web container on PHP's command line:
#   php phorge-site.php <verb> < <JSON on its input>
#
#   auth      {}: the username and password provider, made when there is none, with sign-up, linking and unlinking off
#   admin     {"name", "password", "email", "realname"}: the Workspace's account, an administrator of the site, made or
#             brought back to these values
#   project   {"name", "description", "columns": [...], "workboard"}: the project (seen by every account, edited and
#             joined by an administrator), its workboard and its columns, made when they are not there; with
#             "workboard": false a tag, a project with no workboard
#   accounts  {"project", "accounts": [{"name", "password", "email", "realname", "role"}]}: each account made, or
#             brought back to these values and enabled; an owner or a member is a member of the project, a reader or
#             a stranger is not
#   token     {"user", "name"}: a new Conduit API token of the user under that name (one of the same name ends first),
#             printed
#   sample    {"project", "tasks": [...]}: the sample tasks, once (see sample() below)
#   cancel    {"accounts": [...]}: the accounts disabled; nothing else changes
#   counts    {}: the site's tasks, open tasks, comments, projects, columns and accounts, as JSON
#   list      {}: the accounts (administrator, member of the project, disabled) and the projects with their tasks
#   tidy      {}: what a test run stopped half way left: its tasks ("Webship test …") and the projects a test made
#             ("Webship test …"), destroyed with Phorge's own destruction
#
# What it reads, accounts and their passwords, comes on its input, never on a command line. Phorge's own checks apply:
# an error of Phorge's ends the verb with its message and the exit code 1.
if (php_sapi_name() != 'cli') {
  echo "phorge-site.php runs on PHP's command line only.\n";
  exit(1);
}
$root = getenv('PHORGE_ROOT') ?: '/var/www/html/phorge';
require_once $root.'/scripts/init/init-script.php';

function site_fail($message) {
  fwrite(STDERR, 'phorge-site.php: '.$message."\n");
  exit(1);
}

function site_viewer() {
  return PhabricatorUser::getOmnipotentUser();
}

function site_source() {
  return PhabricatorContentSource::newForSource(PhabricatorConsoleContentSource::SOURCECONST);
}

function site_user($name) {
  return id(new PhabricatorPeopleQuery())->setViewer(site_viewer())->withUsernames(array($name))->executeOne();
}

function site_admin() {
  $admins = id(new PhabricatorPeopleQuery())->setViewer(site_viewer())->withIsAdmin(true)->withIsDisabled(false)->execute();
  if (!$admins) {
    $seen = array();
    foreach (id(new PhabricatorPeopleQuery())->setViewer(site_viewer())->execute() as $user) {
      $seen[] = $user->getUsername().' (isAdmin '.(int)$user->getIsAdmin().', isDisabled '.(int)$user->getIsDisabled().')';
    }
    site_fail('no administrator account; the accounts: '.($seen ? implode(', ', $seen) : 'none'));
  }
  return head(msort($admins, 'getID'));
}

function site_project($name) {
  $projects = id(new PhabricatorProjectQuery())->setViewer(site_viewer())->withNames(array($name))->needMembers(true)->execute();
  return $projects ? head($projects) : null;
}

function site_project_named($name) {
  $project = site_project($name);
  if (!$project) {
    site_fail("no project named '$name'");
  }
  return $project;
}

# A change of an account through Phorge's own editor of accounts, as its People application makes it.
function site_user_change(PhabricatorUser $user, $type, $value) {
  $xactions = array(id(new PhabricatorUserTransaction())->setTransactionType($type)->setNewValue($value));
  id(new PhabricatorUserTransactionEditor())
    ->setActor(site_viewer())
    ->setActingAsPHID(id(new PhabricatorPeopleApplication())->getPHID())
    ->setContentSource(site_source())
    ->setContinueOnNoEffect(true)
    ->setContinueOnMissingFields(true)
    ->applyTransactions($user, $xactions);
}

# The account's password, as its Settings → Password sets it: its account password is replaced, or made.
function site_password(PhabricatorUser $user, $password) {
  $type = PhabricatorAuthPassword::PASSWORD_TYPE_ACCOUNT;
  $passwords = id(new PhabricatorAuthPasswordQuery())
    ->setViewer(site_viewer())
    ->withObjectPHIDs(array($user->getPHID()))
    ->withPasswordTypes(array($type))
    ->withIsRevoked(false)
    ->execute();
  $object = $passwords ? head($passwords) : PhabricatorAuthPassword::initializeNewPassword($user, $type);
  $object->setPassword(new PhutilOpaqueEnvelope($password), $user)->save();
}

# An account made as Phorge's registration makes one (approved, its address verified), or brought back to these values.
function site_account(array $in, $is_admin) {
  foreach (array('name', 'password', 'email', 'realname') as $key) {
    if (!isset($in[$key]) || !strlen((string)$in[$key])) {
      site_fail("an account needs its $key");
    }
  }
  $user = site_user($in['name']);
  if (!$user) {
    $user = id(new PhabricatorUser())
      ->setUsername($in['name'])
      ->setRealname($in['realname'])
      ->setIsApproved(1);
    $email = id(new PhabricatorUserEmail())
      ->setAddress($in['email'])
      ->setIsVerified(1);
    $user->openTransaction();
      id(new PhabricatorUserEditor())->setActor($user)->createNewUser($user, $email);
      if ($is_admin) {
        # As Phorge's own setup makes its first administrator: in the transaction that makes the account, so nothing
        # (the daemons' work on a new account) loads it before it is one, and writes it back as it was.
        site_user_change($user, PhabricatorUserEmpowerTransaction::TRANSACTIONTYPE, true);
      }
    $user->saveTransaction();
    $user = site_user($in['name']);
  } else {
    if ($user->getRealName() !== $in['realname']) {
      $user->setRealname($in['realname'])->save();
    }
    if ($user->getIsDisabled()) {
      site_user_change($user, PhabricatorUserDisableTransaction::TRANSACTIONTYPE, false);
    }
    if (!$user->getIsApproved()) {
      $user->setIsApproved(1)->save();
    }
  }
  site_password($user, $in['password']);
  if ((bool)$user->getIsAdmin() !== (bool)$is_admin) {
    site_user_change($user, PhabricatorUserEmpowerTransaction::TRANSACTIONTYPE, (bool)$is_admin);
  }
  return site_user($in['name']);
}

function auth(array $in) {
  $configs = id(new PhabricatorAuthProviderConfigQuery())
    ->setViewer(site_viewer())
    ->withProviderClasses(array('PhabricatorPasswordAuthProvider'))
    ->execute();
  if ($configs) {
    echo "The username and password provider is there.\n";
    return;
  }
  $provider = new PhabricatorPasswordAuthProvider();
  $provider->getDefaultProviderConfig()
    ->setProviderType($provider->getProviderType())
    ->setProviderDomain($provider->getProviderDomain())
    ->setShouldAllowRegistration(0)
    ->setShouldAllowLink(0)
    ->setShouldAllowUnlink(0)
    ->save();
  echo "The username and password provider is on; sign-up is off.\n";
}

function admin(array $in) {
  $user = site_account($in, true);
  if (!$user->getIsAdmin() || $user->getIsDisabled()) {
    site_fail($user->getUsername().' is not an enabled administrator after the change (isAdmin '.(int)$user->getIsAdmin().', isDisabled '.(int)$user->getIsDisabled().')');
  }
  echo 'The administrator is ', $user->getUsername(), ".\n";
}

# A change of a project through Phorge's own editor of projects.
function site_project_change(PhabricatorProject $project, PhabricatorUser $actor, array $xactions) {
  id(new PhabricatorProjectTransactionEditor())
    ->setActor($actor)
    ->setContentSource(site_source())
    ->setContinueOnNoEffect(true)
    ->setContinueOnMissingFields(true)
    ->applyTransactions($project, $xactions);
}

function site_columns(PhabricatorProject $project) {
  return id(new PhabricatorProjectColumnQuery())
    ->setViewer(site_viewer())
    ->withProjectPHIDs(array($project->getPHID()))
    ->execute();
}

function project(array $in) {
  $admin = site_admin();
  $project = site_project($in['name']);
  if (!$project) {
    $project = PhabricatorProject::initializeNewProject($admin);
    $xactions = array();
    $xactions[] = id(new PhabricatorProjectTransaction())
      ->setTransactionType(PhabricatorProjectNameTransaction::TRANSACTIONTYPE)
      ->setNewValue($in['name']);
    $xactions[] = id(new PhabricatorProjectTransaction())
      ->setTransactionType(PhabricatorTransactions::TYPE_CUSTOMFIELD)
      ->setOldValue('')
      ->setMetadataValue('customfield:key', 'std:project:internal:description')
      ->setNewValue(isset($in['description']) ? $in['description'] : '');
    # Every account sees the project; an administrator edits it and says who is in it.
    $xactions[] = id(new PhabricatorProjectTransaction())
      ->setTransactionType(PhabricatorTransactions::TYPE_VIEW_POLICY)
      ->setNewValue(PhabricatorPolicies::POLICY_USER);
    $xactions[] = id(new PhabricatorProjectTransaction())
      ->setTransactionType(PhabricatorTransactions::TYPE_EDIT_POLICY)
      ->setNewValue(PhabricatorPolicies::POLICY_ADMIN);
    $xactions[] = id(new PhabricatorProjectTransaction())
      ->setTransactionType(PhabricatorTransactions::TYPE_JOIN_POLICY)
      ->setNewValue(PhabricatorPolicies::POLICY_ADMIN);
    site_project_change($project, $admin, $xactions);
    $project = site_project_named($in['name']);
  }
  # A tag: a project with no workboard, that tasks carry beside their project.
  if (isset($in['workboard']) && !$in['workboard']) {
    echo 'The project ', $project->getName(), ' (', $project->getPHID(), "): a tag, with no workboard.\n";
    return;
  }
  # Its workboard, as "Create Workboard" makes it: the default column (Backlog) first.
  $columns = site_columns($project);
  if (!$columns) {
    PhabricatorProjectColumn::initializeNewColumn($admin)
      ->setSequence(0)
      ->setProperty('isDefault', true)
      ->setProjectPHID($project->getPHID())
      ->save();
  }
  if (!$project->getHasWorkboard()) {
    site_project_change($project, $admin, array(
      id(new PhabricatorProjectTransaction())
        ->setTransactionType(PhabricatorProjectWorkboardTransaction::TRANSACTIONTYPE)
        ->setNewValue(1),
    ));
  }
  $have = array();
  foreach (site_columns($project) as $column) {
    $have[$column->getDisplayName()] = true;
  }
  $sequence = count($have);
  foreach (isset($in['columns']) ? $in['columns'] : array() as $name) {
    if (!isset($have[$name])) {
      PhabricatorProjectColumn::initializeNewColumn($admin)
        ->setSequence($sequence++)
        ->setName($name)
        ->setProjectPHID($project->getPHID())
        ->save();
    }
  }
  echo 'The project ', $project->getName(), ' (', $project->getPHID(), '): ',
    implode(', ', mpull(msort(site_columns($project), 'getSequence'), 'getDisplayName')), ".\n";
}

function accounts(array $in) {
  $admin = site_admin();
  $project = isset($in['project']) ? site_project_named($in['project']) : null;
  $in_project = array();
  $out_project = array();
  foreach (isset($in['accounts']) ? $in['accounts'] : array() as $row) {
    $user = site_account($row, false);
    $role = isset($row['role']) ? $row['role'] : '';
    if ($role === 'owner' || $role === 'member') {
      $in_project[] = $user->getPHID();
    } else {
      $out_project[] = $user->getPHID();
    }
    echo 'The account ', $user->getUsername(), ' (', $role ? $role : 'no role', ").\n";
  }
  if ($project) {
    $members = $project->getMemberPHIDs();
    $add = array_values(array_diff($in_project, $members));
    $remove = array_values(array_intersect($out_project, $members));
    if ($add || $remove) {
      $change = array();
      if ($add) {
        $change['+'] = array_fuse($add);
      }
      if ($remove) {
        $change['-'] = array_fuse($remove);
      }
      site_project_change($project, $admin, array(
        id(new PhabricatorProjectTransaction())
          ->setTransactionType(PhabricatorTransactions::TYPE_EDGE)
          ->setMetadataValue('edge:type', PhabricatorProjectProjectHasMemberEdgeType::EDGECONST)
          ->setNewValue($change),
      ));
    }
  }
}

function token(array $in) {
  $user = site_user(isset($in['user']) ? $in['user'] : '');
  if (!$user || $user->getIsDisabled()) {
    site_fail('no active account named \''.(isset($in['user']) ? $in['user'] : '').'\'');
  }
  $name = isset($in['name']) ? $in['name'] : 'Webship Workspace';
  $tokens = id(new PhabricatorConduitTokenQuery())
    ->setViewer(site_viewer())
    ->withObjectPHIDs(array($user->getPHID()))
    ->withTokenTypes(array(PhabricatorConduitToken::TYPE_STANDARD))
    ->withExpired(false)
    ->execute();
  foreach ($tokens as $old) {
    # As Settings → Conduit API Tokens → Terminate does: the token expires now.
    if ($old->getTokenName() === $name) {
      $old->setExpires(PhabricatorTime::getNow() - 1)->save();
    }
  }
  $token = PhabricatorConduitToken::initializeNewToken($user->getPHID(), PhabricatorConduitToken::TYPE_STANDARD)
    ->setTokenName($name);
  $token->save();
  echo $token->getToken(), "\n";
}

# A change of a task through Phorge's own editor of tasks, as an account.
function site_task_change(ManiphestTask $task, PhabricatorUser $actor, array $xactions) {
  id(new ManiphestTransactionEditor())
    ->setActor($actor)
    ->setContentSource(site_source())
    ->setContinueOnNoEffect(true)
    ->setContinueOnMissingFields(true)
    ->applyTransactions($task, $xactions);
}

function site_xaction($type, $value) {
  return id(new ManiphestTransaction())->setTransactionType($type)->setNewValue($value);
}

# The sample tasks, once: each {"title", "description", "author", "priority", "status", "owner", "subscribers": [...],
# "column", "tags": [...], "restricted", "comments": [{"author", "text"}]}, in the project (and the tags named: projects
# made before), made by its author.
function sample(array $in) {
  $project = site_project_named($in['project']);
  $have = queryfx_one(id(new ManiphestTask())->establishConnection('r'), 'SELECT COUNT(*) N FROM %T', id(new ManiphestTask())->getTableName());
  if ((int)$have['N'] > 0) {
    echo "The sample tasks are there already.\n";
    return;
  }
  $columns = mpull(site_columns($project), null, 'getDisplayName');
  foreach ($in['tasks'] as $row) {
    $author = site_user($row['author']);
    if (!$author) {
      site_fail("no account named '{$row['author']}'");
    }
    $task = ManiphestTask::initializeNewTask($author);
    $xactions = array();
    $xactions[] = site_xaction(ManiphestTaskTitleTransaction::TRANSACTIONTYPE, $row['title']);
    $xactions[] = site_xaction(ManiphestTaskDescriptionTransaction::TRANSACTIONTYPE, isset($row['description']) ? $row['description'] : '');
    $xactions[] = site_xaction(ManiphestTaskPriorityTransaction::TRANSACTIONTYPE, isset($row['priority']) ? $row['priority'] : 'normal');
    $tags = array($project->getPHID());
    foreach (isset($row['tags']) ? $row['tags'] : array() as $name) {
      $tag = site_project_named($name);
      $tags[] = $tag->getPHID();
    }
    $xactions[] = id(new ManiphestTransaction())
      ->setTransactionType(PhabricatorTransactions::TYPE_EDGE)
      ->setMetadataValue('edge:type', PhabricatorProjectObjectHasProjectEdgeType::EDGECONST)
      ->setNewValue(array('=' => array_fuse($tags)));
    # Every account sees a task; the project's members edit it. A restricted task is the members' alone.
    $xactions[] = site_xaction(PhabricatorTransactions::TYPE_VIEW_POLICY, empty($row['restricted']) ? PhabricatorPolicies::POLICY_USER : $project->getPHID());
    $xactions[] = site_xaction(PhabricatorTransactions::TYPE_EDIT_POLICY, $project->getPHID());
    if (!empty($row['subscribers'])) {
      $phids = array();
      foreach ($row['subscribers'] as $name) {
        $phids[] = site_user($name)->getPHID();
      }
      $xactions[] = site_xaction(PhabricatorTransactions::TYPE_SUBSCRIBERS, array('=' => $phids));
    }
    site_task_change($task, $author, $xactions);

    $later = array();
    if (!empty($row['owner'])) {
      $later[] = site_xaction(ManiphestTaskOwnerTransaction::TRANSACTIONTYPE, site_user($row['owner'])->getPHID());
    }
    if (!empty($row['column']) && isset($columns[$row['column']])) {
      $later[] = site_xaction(PhabricatorTransactions::TYPE_COLUMNS, array(array('columnPHID' => $columns[$row['column']]->getPHID())));
    }
    if ($later) {
      site_task_change($task, $author, $later);
    }
    foreach (isset($row['comments']) ? $row['comments'] : array() as $comment) {
      $by = site_user($comment['author']);
      site_task_change($task, $by, array(
        id(new ManiphestTransaction())
          ->setTransactionType(PhabricatorTransactions::TYPE_COMMENT)
          ->attachComment(id(new ManiphestTransactionComment())->setContent($comment['text'])),
      ));
    }
    if (!empty($row['status']) && $row['status'] !== 'open') {
      site_task_change($task, $author, array(site_xaction(ManiphestTaskStatusTransaction::TRANSACTIONTYPE, $row['status'])));
    }
    echo 'T', $task->getID(), ': ', $row['title'], "\n";
  }
}

function cancel(array $in) {
  foreach (isset($in['accounts']) ? $in['accounts'] : array() as $name) {
    $user = site_user($name);
    if ($user && !$user->getIsDisabled() && !$user->getIsAdmin()) {
      site_user_change($user, PhabricatorUserDisableTransaction::TRANSACTIONTYPE, true);
      echo $name, " can no longer log in.\n";
    }
  }
}

function site_count($object, $where = '') {
  $row = queryfx_one($object->establishConnection('r'), 'SELECT COUNT(*) N FROM %T'.$where, $object->getTableName());
  return (int)$row['N'];
}

function counts() {
  $conn = id(new ManiphestTask())->establishConnection('r');
  $open = queryfx_one($conn, 'SELECT COUNT(*) N FROM %T WHERE status IN (%Ls)', id(new ManiphestTask())->getTableName(), ManiphestTaskStatus::getOpenStatusConstants());
  echo json_encode(array(
    'tasks' => site_count(new ManiphestTask()),
    'open_tasks' => (int)$open['N'],
    'comments' => site_count(new ManiphestTransactionComment(), ' WHERE isDeleted = 0'),
    'projects' => site_count(new PhabricatorProject()),
    'columns' => site_count(new PhabricatorProjectColumn()),
    'accounts' => site_count(new PhabricatorUser()),
  )), "\n";
}

function site_list() {
  $users = id(new PhabricatorPeopleQuery())->setViewer(site_viewer())->execute();
  $projects = id(new PhabricatorProjectQuery())->setViewer(site_viewer())->needMembers(true)->execute();
  foreach (msort($users, 'getID') as $user) {
    $in = array();
    foreach ($projects as $project) {
      if (in_array($user->getPHID(), $project->getMemberPHIDs())) {
        $in[] = $project->getName();
      }
    }
    printf("  %-14s %-24s %s%s%s\n", $user->getUsername(), $user->getRealName(), $user->getIsAdmin() ? 'administrator' : 'account',
      $in ? ', a member of '.implode(', ', $in) : '', $user->getIsDisabled() ? ' (cannot log in)' : '');
  }
  foreach ($projects as $project) {
    $tasks = id(new ManiphestTaskQuery())->setViewer(site_viewer())->withEdgeLogicPHIDs(
      PhabricatorProjectObjectHasProjectEdgeType::EDGECONST, PhabricatorQueryConstraint::OPERATOR_AND, array($project->getPHID()))->execute();
    $open = 0;
    foreach ($tasks as $task) {
      $open += $task->isClosed() ? 0 : 1;
    }
    echo '  project ', $project->getName(), ': ', count($tasks), ' tasks (', $open, " open)\n";
  }
}

function tidy() {
  $count = 0;
  $engine = new PhabricatorDestructionEngine();
  $rows = queryfx_all(id(new ManiphestTask())->establishConnection('r'), 'SELECT id, title FROM %T WHERE title LIKE %>', id(new ManiphestTask())->getTableName(), 'Webship test');
  foreach ($rows as $row) {
    $task = id(new ManiphestTaskQuery())->setViewer(site_viewer())->withIDs(array($row['id']))->executeOne();
    if ($task) {
      $engine->destroyObject($task);
      echo 'Destroyed T', $row['id'], ': ', $row['title'], "\n";
      $count++;
    }
  }
  $rows = queryfx_all(id(new PhabricatorProject())->establishConnection('r'), 'SELECT id, name FROM %T WHERE name LIKE %>', id(new PhabricatorProject())->getTableName(), 'Webship test');
  foreach ($rows as $row) {
    $project = id(new PhabricatorProjectQuery())->setViewer(site_viewer())->withIDs(array($row['id']))->executeOne();
    if ($project) {
      $engine->destroyObject($project);
      echo 'Destroyed the project ', $row['name'], "\n";
      $count++;
    }
  }
  echo $count ? '' : "Nothing a test run left.\n";
}

$verb = isset($argv[1]) ? $argv[1] : '';
$input = stream_get_contents(STDIN);
$in = $input === '' ? array() : json_decode($input, true);
if (!is_array($in)) {
  site_fail('its input is not JSON');
}
try {
  switch ($verb) {
    case 'auth': auth($in); break;
    case 'admin': admin($in); break;
    case 'project': project($in); break;
    case 'accounts': accounts($in); break;
    case 'token': token($in); break;
    case 'sample': sample($in); break;
    case 'cancel': cancel($in); break;
    case 'counts': counts(); break;
    case 'list': site_list(); break;
    case 'tidy': tidy(); break;
    default: site_fail('a verb, please: auth, admin, project, accounts, token, sample, cancel, counts, list or tidy');
  }
} catch (Exception $e) {
  site_fail(get_class($e).': '.$e->getMessage());
}
