@session
Feature: Logging in and out
  An account logs in with its username and its password, and logs out from its account menu; a wrong password is
  refused with the site's message and leaves no session.

  Scenario: An account logs in and out
    Given I am not logged in
    When I log in with the "member" user
    Then I should be logged in as "Member Test"
    When I log out
    Then I should not be logged in

  Scenario: A wrong password is refused
    Given I am not logged in
    When I log in as "member" with the password "not-the-right-password"
    Then the login should be refused with "Username or password are incorrect."
    And I should not be logged in
