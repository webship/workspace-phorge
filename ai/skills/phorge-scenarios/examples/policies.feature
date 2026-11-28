@policies
Feature: What an account outside the project may not do
  The site has no roles beyond its administrators: what an account may do with a task comes from the task's policies.
  Every account sees the sample tasks and the project's members edit them; one task only the members see.

  Scenario: A reader sees a task of the project but may not edit it
    Given I am a logged in user with the "reader" user
    When I open the task "The greeting script says Helo instead of Hello"
    Then I should not be able to edit the task
    And I should not be able to change the status of the task
    And I should not be able to move the task on the workboard

  Scenario: A member may edit the same task
    Given I am a logged in user with the "member" user
    When I open the task "The greeting script says Helo instead of Hello"
    Then I should be able to edit the task
    And I should be able to change the status of the task
    And I should be able to assign the task

  @js-off
  Scenario: Someone outside the project is refused the task only its members see
    Given I am a logged in user with the "stranger" user
    Then I should be refused the task "The release checklist of the greeting"
    When I open the task list "All Tasks"
    Then the task list should not show "The release checklist of the greeting"
    And the task list should show "The usage line spells greeting as greting"
