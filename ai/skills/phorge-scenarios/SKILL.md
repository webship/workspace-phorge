---
name: phorge-scenarios
description: Write webship-js scenarios for a Phorge site (the open-source software development platform) of the Webship Workspace from phrases that exist — the Phorge step pack's steps by area (logging in and out and a refused login, test content, a new task, one task with its comments, status, priority, assignee, tags, workboard column and subscribers, the task lists and the search, the workboard, and what an account outside the project may not do), the sample content they read, and the traps found on real sites. Use when writing or fixing a Phorge scenario.
---

# phorge-scenarios

Scenarios for a site built with the Phorge plugin (`bash cmd-phorge-project.sh <site> --install --add-users
--sample-content`) in a container-based workspace (DDEV by default), tested with webship-js and
`@webship-js/phorge-steps` once `bash cmd-tools-testing.sh <site>` set the project up. Every phrase below exists in
the pack or in webship-js; a scenario names no platform.

## Accounts

- `Given I am a logged in user with the "member" user`: `owner` and `member`, members of the project Webship site
  (whose members edit its tasks), `reader` and `stranger`, outside it. `Given I am not logged in` for a visitor.
- Phorge has no roles beyond its administrators: what an account may do comes from the policies of the project and its
  tasks.
- The accounts are made by the build (`cmd-tools-phorge-cli.sh <site> --add-users`); a suite never creates or deletes
  one, and never writes a password: it logs in by the handle. Each logs in with its username (`member`) and has a real
  name (`Member Test`); the site shows the username beside the picture.

## Phrases by area

| Area | Steps |
| --- | --- |
| Session | `I am a logged in user with the "member" user`, `I log in with the "member" user`, `I log in as "member" with the password "…"`, `the login should be refused with "Username or password are incorrect."`, `I am not logged in`, `I log out`, `I should be logged in as "Member Test"`, `I should not be logged in` |
| Test content | `there is a task "Webship test …" in the project "Webship site"` (put away after the scenario), `there is no task "Webship test …" in the project "Webship site"`, `I create the task "Webship test …" in the project "Webship site"` (put away after the scenario) |
| One task | `I open the task "…"` (its title, or its number "T1"), `I add the comment "…" to the task`, `the task should show the comment "…" by "member"`, `I change the status of the task to "Resolved"`, `the task should have the status "Resolved"`, `I change the priority of the task to "High"`, `the task should have the priority "High"`, `I assign the task to "member"`, `the task should be assigned to "member"`, `I add the tag "Documentation" to the task`, `the task should have the tag "Documentation"`, `I move the task to the column "In Progress"`, `the task should be in the column "In Progress"`, `I subscribe to the task`, `the task should be subscribed by "member"`, `the task should be authored by "member"` |
| The lists | `I open the task list "Assigned"` (Assigned, Authored, Subscribed, Open Tasks, All Tasks), `I search the tasks for "greting"`, `the task list should show "…"` (`should not show`), `I open the workboard of the project "Webship site"` (`… with its closed tasks`), `the column "In Progress" should list "…"` (`should not list`) |
| What an account may not do | `I should not be able to edit the task` (`should be able to`), `I should not be able to change the status of the task`, `I should not be able to assign the task`, `I should not be able to move the task on the workboard`, `I should be refused the task "…"` |

## The sample content

`--sample-content` gives the tag Documentation (a project with no workboard) and four tasks of Webship site, on its
workboard (Backlog, In Progress, Done), seen by every account and edited by the project's members: "The greeting script
says Helo instead of Hello" (T1, by owner, high, assigned to member, subscribed by both, in In Progress, with owner's
comment "Seen on the test site: the greeting prints Helo."), "The usage line spells greeting as greting" (T2, by
member, normal, nobody's, tagged Documentation, in Backlog), "The greeting script ends without a newline" (T3, by
owner, low, assigned to owner, resolved, in Done, with member's comment "Checked: the output ends with a newline
now.") and "The release checklist of the greeting" (T4, by owner, in Backlog, seen only by the project's members). A
suite reads them and never changes them.

## Traps found on real sites

- A change is an action of the comment form ("Add Action..."), sent with "Set Sail for Adventure"; the site reloads the
  task's page after it. An action that changes nothing (a status the task has already) makes the site ask what to do:
  the step fails with what the site says.
- A task's page says its status in its header: "Open, <priority>" for an open task, "Closed, <status>" for a closed one.
- Closing a task that has no assignee makes the account that closes it its assignee.
- The workboard shows the open tasks; `… with its closed tasks` shows the others too. Its cards are drawn after the page
  loads.
- The author of a task is subscribed to it.
- The search reads the site's search index, which Phorge's daemons write a moment after a task is made or changed:
  search for a task that was there before the run.
- Phorge destroys nothing through its pages or its API: the steps put a task they made away (closed as Invalid,
  renamed "Webship test (put away) …"), and `bash cmd-tools-phorge-cli.sh <site> --tidy` destroys them for good.
- A task an account may not see answers "You Shall Not Pass": tag those scenarios `@js-off`, since the browser logs
  the refused page.
- Tag with a project the site has ("Documentation"): a project a test makes outlives the task.

## Whole features

`examples/` holds three features that pass on a site built with `--install --add-users --sample-content`: the session
(`session.feature`), a task worked by a member (`task.feature`) and what an account outside the project may not do
(`policies.feature`).

## The book

For any automated functional testing in this work (a Gherkin feature, a step definition, choosing a
step, a test run and its failures), read the book *Automated Functional Testing Recipes* first.

- **Where.** Use the first that exists: `.claude/automated-functional-testing-recipes/` in the project,
  `~/.claude/automated-functional-testing-recipes/` (installed by webship/webship-js-ai-agent,
  webship/webship-js-skills or webship/ai-agents), or
  https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes
- **How.** Its `README.md` first, then the chapter that matches the task (one file per chapter,
  named by its subject), not the single complete file.
- **Which wins.** The installed webship-js package and the step pack are the source of truth for
  step phrasing. When they differ from the book, follow them and say so.
- **For a site.** Start with `ch10-authentication-authorization.md` (logins, refusals and what each role may do),
  `ch07-waiting-dynamic-content.md` (waiting on the app's own signals) and `ch26-testing-cms-applications.md`
  (content made and removed, roles, a workflow across roles).
