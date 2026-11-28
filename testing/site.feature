@site
Feature: The tasks of the site
  A first feature of a Phorge site of the Webship Workspace, placed by the testing setup: the site opens on its login
  form, a member reads the sample project's tasks and its workboard, and works a task of its own, which is put away
  after the scenario; someone outside the project is refused the task only its members see. It passes on a site built
  with --install --add-users --sample-content; add your own features beside it.

  # A visitor gets the login form: the site has no anonymous access and no sign-up.
  Scenario: The site opens on its login form
    Given I am not logged in
    When I go to the homepage
    Then I should see "Log In"
    And "input[name='username']" should be attached

  Scenario: A member reads the sample project's tasks and its workboard
    Given I am a logged in user with the "member" user
    When I open the task list "Assigned"
    Then the task list should show "The greeting script says Helo instead of Hello"
    When I open the workboard of the project "Webship site"
    Then the column "In Progress" should list "The greeting script says Helo instead of Hello"

  Scenario: A member works a task of its own
    Given there is a task "Webship test site" in the project "Webship site"
    And I am a logged in user with the "member" user
    When I open the task "Webship test site"
    And I add the comment "Checked on the test site" to the task
    And I change the status of the task to "Resolved"
    Then the task should show the comment "Checked on the test site" by "member"
    And the task should have the status "Resolved"

  @js-off
  Scenario: Someone outside the project is refused the task only its members see
    Given I am a logged in user with the "stranger" user
    Then I should be refused the task "The release checklist of the greeting"
