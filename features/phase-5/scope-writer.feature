# context: Phase 5 drift detection, the scope writer records the boundary outside the worktree
# origin: epic #6
@feature:scope-writer
Feature: The scope writer writes scope.json from the issue's Touches and records each run
  The confined writer agent-flow-scope reads the bound issue's "## Touches" section, writes scope.json, and records each run in host state, outside the worktree: when, the invoking role as the host saw it (the agent type in the hook payload, never an agent-supplied name), the recorded base commit (the ancestry anchor), the target ref and the scope text. Only a host-observed pm role or the main session may run it.

  @scenario:S1
  Scenario: The writer writes scope.json from the bound issue's Touches
    Given a worktree bound to issue 42 whose body has the "## Touches" entries "`core/src/drift/**`" and "`features/phase-5/drift-approval.feature`"
    When the pm role runs agent-flow-scope on the worktree
    Then .agent-flow/scope.json holds the entries "core/src/drift/**" and "features/phase-5/drift-approval.feature"
    And the reply is "written"

  @scenario:S2 @wip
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

  @scenario:S3 @wip
  Scenario: No Touches section is refused
    Given a worktree bound to issue 42 whose body has no "## Touches" section
    When the pm role runs agent-flow-scope on the worktree
    Then the writer refuses with the reason "no Touches section"
    And .agent-flow/scope.json does not exist

  @scenario:S4 @wip
  Scenario: No issue binding is refused
    Given a worktree with no issue binding in host state
    When the pm role runs agent-flow-scope on the worktree
    Then the writer refuses with the reason "no issue binding"
    And no gh call is made

  @scenario:S5 @wip
  Scenario: Each writer run is recorded outside the worktree with its recorded base and target ref
    Given a worktree at commit "a1b2c3d" on a branch whose PR base is "main", bound to issue 42 with a valid "## Touches" section
    When the pm role runs agent-flow-scope on the worktree
    Then the host state outside the worktree holds one scope run with the invoker "pm", the recorded base "a1b2c3d", the target ref "origin/main" (the remote-tracking ref of the PR's base branch, not the local "main"), the time of the run and the scope text

  @scenario:S6 @wip
  Scenario Outline: An implementing agent or the architect cannot run the writer in Claude Code
    Given a Claude Code session whose agent type the hook sees as <agent_type>
    When that session runs agent-flow-scope
    Then the hook refuses the call because the host observes no pm role and no main session
    And no scope run is recorded
    And .agent-flow/scope.json is unchanged

    Examples:
      | agent_type                |
      | "agentic-team:dev-mid"    |
      | "agentic-team:dev-senior" |
      | "agentic-team:dev-junior" |
      | "agentic-team:architect"  |

  @scenario:S7 @wip
  Scenario: An implementing agent or the architect cannot run the writer in OpenCode
    Given an OpenCode session whose agent type the rule guard sees as "dev-junior"
    When that session runs agent-flow-scope
    Then the rule guard refuses the call because the host observes no pm role and no main session
    And no scope run is recorded
    And .agent-flow/scope.json is unchanged

  @scenario:S8 @wip
  Scenario: The pm role can run it
    Given a Claude Code session whose agent type the hook sees as "agentic-team:pm"
    And a worktree bound to issue 42 with a valid "## Touches" section
    When that session runs agent-flow-scope
    Then the call is allowed and the scope is written
    And the scope run records the invoker "pm"

  @scenario:S9 @wip
  Scenario: A second run adds a second record and the first recorded base stays the ancestry anchor
    Given a first writer run recorded at commit "a1b2c3d"
    And the worktree is now at commit "e4f5a6b"
    When the pm role runs agent-flow-scope on the worktree
    Then the host state holds two scope runs
    And the recorded base is "a1b2c3d"
    And the diff origin is computed from the merge-base with the recorded target ref

  @scenario:S10 @wip
  Scenario: The main session can run it
    Given a Claude Code session with no agent type, the main session
    And a worktree bound to issue 42 with a valid "## Touches" section
    When that session runs agent-flow-scope
    Then the call is allowed and the scope is written
    And the scope run records the invoker "main"
