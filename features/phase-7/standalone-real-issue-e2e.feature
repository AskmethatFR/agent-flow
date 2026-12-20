# origin: #289
@feature:standalone-real-issue-e2e @manual
Feature: Prove a real issue launch to done outside Paseo

  @scenario:S1
  Scenario: A real Claude Code issue launch is followable outside Paseo
    Given one real Claude Code issue is launched outside Paseo with the existing capture path
    And the issue is admitted to the delivered local follow capability
    When the operator selects the issue through that capability
    Then the local follow reply shows its title, ordered steps, current step and time spent

  @scenario:S2
  Scenario: The followed real issue reaches done without reselection
    Given the operator is following that real issue through the delivered local follow capability with unfinished steps
    When its run data records the last step as done
    Then without reselection the local follow reply shows every step done, final time spent and every logged decision

  @scenario:S3
  Scenario: The local follow matches the existing run records
    Given the real Claude Code issue has run records written by the existing capture path
    When the operator refreshes the followed issue through the delivered local follow capability
    Then the local follow reply matches those same records for title, steps, current step, time spent and decisions

  @scenario:S4
  Scenario: The proof leaves core and frozen data contracts unchanged
    Given a baseline of core and the frozen `.agent-flow/` data contracts was recorded before launch
    When the launch-to-done evidence from the delivered local follow capability is compared with that baseline
    Then the adapter-level evidence shows no change to core or to any frozen data contract
