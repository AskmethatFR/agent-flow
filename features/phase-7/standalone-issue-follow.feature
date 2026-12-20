# origin: #287
@feature:standalone-issue-follow
Feature: Follow a selected active issue standalone
  @scenario:S1
  Scenario: Selected issue shows core-derived plan progress
    Given standalone Agent Flow lists an active issue with a readable plan
    When the operator selects that issue
    Then its title, ordered steps, current step and time spent are shown
