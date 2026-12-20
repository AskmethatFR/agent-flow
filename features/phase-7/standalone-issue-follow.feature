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

  @scenario:S3
  Scenario: Contract errors appear without hiding readable run data
    Given the operator follows an issue with readable run data
    When a decisions.jsonl line becomes malformed
    Then the next refresh shows the file-and-line error, keeps valid steps and decisions, and echoes neither the bad line nor a path

  @scenario:S4
  Scenario: Followed issue refreshes as run data changes
    Given the operator follows an issue with a current step and a logged decision
    When its run data changes
    Then without reselection its current step, time spent and decisions are updated

  @scenario:S5
  Scenario: Unadmitted issue selection is refused without disclosure
    Given the operator follows one issue and an unadmitted descriptor carries sentinel path and repository URL
    When the operator selects that descriptor's workspace id
    Then "unknown-worktree" is returned, the current detail is unchanged and neither sentinel is disclosed
