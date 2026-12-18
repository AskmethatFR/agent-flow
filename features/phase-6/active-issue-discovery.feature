# origin: #266
@feature:active-issue-discovery
Feature: Discover active issue snapshots
  @scenario:S1
  Scenario Outline: Only current-project active worktrees are gathered
    Given a visible worktree <location> with <state>
    When the operator asks for active issue snapshots from the current workspace
    Then the reply <outcome>
    Examples:
      | location             | state                                                                                | outcome                                                             |
      | in the current project | not done with an unfinished plan for issue #42 and a pending request                 | contains issue #42's current snapshot, including that request       |
      | in another project     | not done with an unfinished plan                                                     | omits that worktree                                                 |
      | in the current project | no plan                                                                              | omits that worktree                                                 |
      | in the current project | marked done by the host                                                              | omits that worktree                                                 |
      | in the current project | not done with every plan step done                                                   | omits that worktree                                                 |
      | in the current project | not done with an unfinished plan for issue #42 and an unreadable requests file       | contains issue #42's snapshot with its read error                   |
