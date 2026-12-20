# context: Panel display
# origin: #300, #334
@feature:panel-mobile-display
Feature: Read the plan on a phone

  @scenario:S1
  Scenario Outline: Steps list vertically with no horizontal scroll
    Given a plan with 7 steps and a screen <width> px wide
    When the operator opens the Agent Flow panel
    Then the 7 steps appear one under the other in plan order
    And the panel has no horizontal scroll
    Examples:
      | width |
      | 360   |
      | 430   |

  @scenario:S2
  Scenario: A tapped step opens its detail under it
    Given a step with one decision and a step after it
    When the operator taps the step
    Then its decision shows directly under that step
    And the next step is below the detail

  @scenario:S7
  Scenario Outline: Tappable rows are at least 44 px tall
    Given a plan with a step and a running agent to choose
    When the operator opens the Agent Flow panel
    Then the <row> has a hit area of at least 44 px
    Examples:
      | row             |
      | step row        |
      | agent choice    |
      | clear selection |

  @scenario:S10
  Scenario: Steps and section titles are announced by role and state
    Given a plan with two steps, one open
    When the operator opens the Agent Flow panel
    Then each step row is a button, expanded for the open one and collapsed for the other
    And "To decide" and "Snapshot errors" are headers
