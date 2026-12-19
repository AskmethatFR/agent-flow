# origin: #291
@feature:running-agent-picker
Feature: Choose a running agent without a plan

  @scenario:S1
  Scenario Outline: The picker selects only eligible running agents
    Given <context> and no agent is selected
    When the operator chooses "<choice>" as the agent selection
    Then the panel <outcome>

    Examples:
      | context | choice | outcome |
      | a current-project plan-less worktree "w7" with a running host agent | Running agent · w7 | shows "Running agent · w7" as selected with state "running" |
      | a current-project plan-less worktree "w7" with an initializing host agent | Running agent · w7 | shows "Running agent · w7" as selected with state "running" |
      | a current-project plan-less worktree "w7" with an idle host agent | Running agent · w7 | refuses the choice without changing the current selection |
      | a current-project plan-less worktree "w7" with a closed host agent | Running agent · w7 | refuses the choice without changing the current selection |
      | a running host agent in another project's plan-less worktree "w7" | Running agent · w7 | refuses the choice without changing the current selection |
      | no worktree named "missing" | Running agent · missing | refuses the choice without changing the current selection |

  @scenario:S2
  Scenario: Selecting a plan-less row opens worktree detail
    Given "Running agent · w7" is selected on a plan-less worktree
    When the operator selects that row
    Then the panel opens worktree "w7" detail
