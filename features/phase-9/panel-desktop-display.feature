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
