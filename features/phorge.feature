Feature: The Phorge plugin on the dashboard
  Once the plugin is activated and installed, the sites folders offer the Phorge builder, each AI folder lists the
  items of its kind the plugin ships, the Plugins page lists the plugin with its settings, and the project rows of
  sites and code folders carry the PHORGE menu of tasks once a Phorge is connected.

  # Settings lists every plugin that was added; the package and what the plugin ships are on its own page.
  Scenario: Settings lists the plugin, and its own page names its package, what it ships and its settings
    Given I am on "/settings"
     Then I should see "Phorge"
     When I go to "/settings/plugin/phorge"
     Then I should see "@webship.co/workspace-phorge"
      And I should see "cmd-phorge-project.sh"
      And I should see "phorge-site-builder"
      And I should see "Writes to Phorge (tasks)"

  Scenario: A sites folder offers the Phorge builder
    Given I am on "/dev"
     Then "option[value='cmd-phorge-project.sh']" should be attached

  # The AI folders are searched by name: with every plugin on, a folder lists more than one page of items.
  Scenario: The AI Agents folder lists the agents the plugin ships
    Given I am on "/ai-agents?q=phorge-"
     Then I should see "phorge-site-builder"
      And I should see "phorge-tester"
      And I should see "phorge-issue-worker"

  Scenario: The AI Skills folder lists the skill the plugin ships
    Given I am on "/ai-skills?q=phorge-scenarios"
     Then I should see "phorge-scenarios"

  Scenario: The AI Commands folder lists the command the plugin ships
    Given I am on "/ai-commands?q=phorge-test"
     Then I should see "phorge-test"

  Scenario: The AI Prompts folder lists the prompts the plugin ships
    Given I am on "/ai-prompts?q=phorge-"
     Then I should see "phorge-build-and-test"
      And I should see "phorge-issue-to-branch"

  # The tasks as work items (@webship.co/workspace-tracker). The list asks Phorge again when its View or its filter
  # changes, and Enter submits it. It needs a Phorge with a token, a default project and a project in the dev folder:
  # CI has none, so it skips this, saying why.
  @needs-setting-phorge-token @needs-setting-phorge-default_scope @needs-project-dev
  Scenario: The task list follows its View and its filter
    Given I am on "/dev"
     When I click on the element ".act-menu-phorge > button"
      And I click on the element ".act-menu-phorge a[hx-get*='/tracker/list/']"
     Then eventually I should see "All open tasks ·" within 30 seconds
     When I select "My tasks" from "view"
     Then eventually I should see "My tasks ·" within 30 seconds
     When I fill in "q" with "T1"
      And I press the key "Enter" on the element "input[name=q]"
     Then eventually I should see "Phorge task T1 ·" within 30 seconds
