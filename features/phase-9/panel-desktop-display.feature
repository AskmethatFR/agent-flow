# context: Panel display
# origin: #338, #339
@feature:panel-desktop-display
Feature: Read the plan on a desktop

  @scenario:S1
  Scenario: Steps sit in one row in plan order
    Given a plan with 7 steps and the layout is wide
    When the operator opens the Agent Flow panel
    Then the 7 steps appear side by side in plan order, each with its role, title, status and time
    And the Current marker is on the current step only

  @scenario:S2
  Scenario: A selected step opens its detail in the main column
    Given a step with one decision and one verified fact, and the layout is wide
    When the operator selects the step
    Then the decision and the fact show in the detail column beside the To decide column
    And the steps stay in their row

  @scenario:S3
  Scenario: To decide shows in a side column in snapshot order
    Given a queue of 3 requests in snapshot order and 1 omitted, and the layout is wide
    When the operator opens the Agent Flow panel
    Then the To decide rows show in the side column in the snapshot order, with no re-sorting
    And "Requests not shown: 1" ends the section

  @scenario:S4
  Scenario: Active issues are cards side by side
    Given 3 active issues and the layout is wide
    When the operator opens the Agent Flow panel
    Then the strip shows 3 cards in a row, each with its issue, title and attention label

  @scenario:S5
  Scenario Outline: Each state shows its fixed copy on a wide screen
    Given the poll is <state> and the layout is wide
    When the operator opens the Agent Flow panel
    Then the panel shows "<copy>"
    Examples:
      | state       | copy                                            |
      | loading     | Loading the plan…                               |
      | refused     | Agent Flow cannot read this workspace.          |
      | unreachable | The Agent Flow server did not answer. Retrying. |

  @scenario:S6
  Scenario: A compact screen keeps the vertical layout
    Given a plan with 7 steps and the layout is compact
    When the operator opens the Agent Flow panel and opens the full plan
    Then the 7 steps appear one under the other in plan order
    And a selected step opens its detail directly under it

  @scenario:S7
  Scenario: Each step shows its title and its status apart
    Given a plan with a titled step and a step with a blank title, and the layout is wide
    When the operator opens the Agent Flow panel
    Then each step shows its title, then its status, as two texts
    And the step with a blank title shows "Untitled step"

  @scenario:S8
  Scenario: A wide screen opens on the current step's detail
    Given a plan whose current step and another step each have a decision, and the layout is wide
    When the operator opens the Agent Flow panel
    Then the detail column shows the decision of the current step

  @scenario:S9
  Scenario: Pressing another step on a wide screen selects it instead
    Given a plan whose current step and another step each have a decision, and the layout is wide
    When the operator presses the other step
    Then the detail column shows the decision of the other step only

  @scenario:S10
  Scenario: A compact screen shows no step detail until a press
    Given a plan whose current step and another step each have a decision, and the layout is compact
    When the operator opens the Agent Flow panel
    Then no step detail shows

  @scenario:S11
  Scenario: The steps row spans the top, with the detail and To decide side by side below
    Given a plan whose current step and another step each have a decision, and the layout is wide
    When the operator presses the other step
    Then the steps row sits above the detail column and the To decide column, side by side
    And To decide comes before the plan in reading order
