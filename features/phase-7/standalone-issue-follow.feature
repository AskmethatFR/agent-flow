# origin: #287
@feature:standalone-issue-follow
Feature: Follow a selected active issue standalone
  @scenario:S1
  Scenario: Selected issue shows core-derived plan progress
    Given standalone Agent Flow lists an active issue with a readable plan
    When the operator selects that issue
    Then its title, ordered steps, current step and time spent are shown

  @scenario:S2
  Scenario: Selected issue shows step decisions
    Given the issue has decisions on one step and none on another
    When the operator selects that issue
    Then each decision shows its title, why, rejected options, role and confidence under its step; the other step says no decision was logged
