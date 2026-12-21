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
