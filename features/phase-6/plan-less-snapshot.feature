# origin: #309
@feature:plan-less-snapshot
Feature: Plan-less worktree snapshot

  @scenario:S2
  Scenario: The panel shows no snapshot errors for a plan-less worktree
    Given the snapshot of the current worktree has no steps and no error
    When the user opens the "Agent Flow" tab
    Then the panel shows "No steps yet." and no "Snapshot errors"
