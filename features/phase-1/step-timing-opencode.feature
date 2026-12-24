# context: Phase 1 step timing capture, OpenCode v2 runtime
# origin: #15
@feature:step-timing-opencode
Feature: Step timing capture
  plan.json records when each step starts and ends, with no human intervention.

  @scenario:S1
  Scenario Outline: Step timing is captured automatically
    Given a <runtime> agent starts the step "Implementation"
    When the agent marks the step as done
    Then plan.json contains startedAt and endedAt for that step
    And endedAt is not earlier than startedAt

    Examples:
      | runtime     |
      | OpenCode v2 |

  # origin: #88
  @scenario:S3
  Scenario Outline: Steps started together are each timed from their own start to their own end
    Given a <runtime> agent has the step "Architecture" in progress
    When the agent starts the step "Implementation"
    And the agent marks the step "Architecture" as done
    Then "Architecture" is done with an endedAt
    And step "Architecture" ended after step "Implementation" started
    And "Implementation" is in progress with a startedAt

    Examples:
      | runtime     |
      | OpenCode v2 |

  # origin: #90
  @scenario:S4
  Scenario Outline: Reopening a completed step times the rework as its own step
    Given a <runtime> agent has completed the step "Implementation"
    When the agent reopens the step "Implementation"
    Then "Implementation" is done with an endedAt
    And "Implementation (rework 1)" is in progress with a startedAt

    Examples:
      | runtime     |
      | OpenCode v2 |

  # origin: #399
  @scenario:S5
  Scenario: A started todo becomes Current
    When a Paseo-launched OpenCode agent with a valid worktree plan moves "Implementation" to in_progress
    Then the panel shows "Implementation" as Current within one poll

  @scenario:S6
  Scenario: A completed todo becomes Done
    When a Paseo-launched OpenCode agent with a valid worktree plan moves "Implementation" to completed
    Then the panel shows "Implementation" as Done within one poll

  @scenario:S7
  Scenario: No todo update leaves the rail unchanged
    When a Paseo-launched OpenCode agent with a valid worktree plan finishes a turn without updating todos
    Then the panel shows the same steps in the same states

  @scenario:S8
  Scenario: Capture adds no agent-facing setup
    When the operator inspects a Paseo-launched OpenCode session after a todo reached the panel
    Then the agent has no Agent Flow capture instruction, rule shim or plan-seed request
