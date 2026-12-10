# context: Phase 5 drift detection, the scope writer records the boundary outside the worktree
# origin: epic #6
@feature:scope-writer @wip
Feature: The scope writer writes scope.json from the issue's Touches and records each run
  The confined writer agent-flow-scope reads the bound issue's "## Touches" section, writes scope.json, and records each run in host state: when, the invoking role as the host saw it, the base commit and the scope text. Only the pm role and the main session may run it.

  @scenario:S1
  Scenario: The writer writes scope.json from the bound issue's Touches
    Given a worktree bound to issue 42 whose body has the "## Touches" entries "`core/src/drift/**`" and "`features/phase-5/drift-approval.feature`"
    When the pm role runs agent-flow-scope on the worktree
    Then .agent-flow/scope.json holds the entries "core/src/drift/**" and "features/phase-5/drift-approval.feature"
    And the reply is "written"

  @scenario:S2
  Scenario Outline: A refused entry stops the write
    Given a worktree bound to issue 42 whose "## Touches" section holds the entry <entry>
    And .agent-flow/scope.json does not exist
    When the pm role runs agent-flow-scope on the worktree
    Then the writer refuses with the reason <reason>
    And .agent-flow/scope.json does not exist

    Examples:
      | entry             | reason                         |
      | "`/etc/passwd`"   | absolute path                  |
      | "`../outside.ts`" | parent segment                 |
      | "``"              | empty entry                    |
      | "`**`"            | catch-all pattern              |
      | "plugin manifest" | entry is not a backticked path |

  @scenario:S3
  Scenario: No Touches section is refused
    Given a worktree bound to issue 42 whose body has no "## Touches" section
    When the pm role runs agent-flow-scope on the worktree
    Then the writer refuses with the reason "no Touches section"
    And .agent-flow/scope.json does not exist

  @scenario:S4
  Scenario: No issue binding is refused
    Given a worktree with no issue binding in host state
    When the pm role runs agent-flow-scope on the worktree
    Then the writer refuses with the reason "no issue binding"
    And no gh call is made

  @scenario:S5
  Scenario: Each writer run is recorded outside the worktree with its base commit
    Given a worktree at commit "a1b2c3d" bound to issue 42 with a valid "## Touches" section
    When the pm role runs agent-flow-scope on the worktree
    Then the host state outside the worktree holds one scope run with the invoker "pm", the base "a1b2c3d", the time of the run and the scope text
    And a second run adds a second record and keeps the base "a1b2c3d" of the first run as the diff base

  @scenario:S6
  Scenario Outline: An implementing role or the architect cannot run the writer in Claude Code
    Given a Claude Code session whose role the host observes as "<role>"
    When that role runs agent-flow-scope
    Then the hook refuses the call and no scope run is recorded
    And .agent-flow/scope.json is unchanged

    Examples:
      | role       |
      | dev-mid    |
      | dev-senior |
      | architect  |

  @scenario:S7
  Scenario: An implementing role or the architect cannot run the writer in OpenCode
    Given an OpenCode session whose role the host observes as "dev-junior"
    When that role runs agent-flow-scope
    Then the rule guard refuses the call and no scope run is recorded
    And .agent-flow/scope.json is unchanged

  @scenario:S8
  Scenario: The pm role can run it
    Given a Claude Code session whose role the host observes as "pm"
    And a worktree bound to issue 42 with a valid "## Touches" section
    When that role runs agent-flow-scope
    Then the call is allowed and the scope is written
