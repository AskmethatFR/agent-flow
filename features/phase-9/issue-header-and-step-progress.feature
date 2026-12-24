# context: Panel display
# origin: #354, #345
@feature:issue-header-and-step-progress
Feature: See an issue's worktree branch and step progress

  @scenario:S1
  Scenario: An issue card shows its step position
    Given an active issue whose plan has 6 steps, proposed ones included, and the third is in progress
    When the operator opens the Agent Flow panel
    Then the card of that issue shows "Step 3/6" with its issue, title and attention label

  @scenario:S2
  Scenario: Each card shows its own step position
    Given 2 active issues, one at step 3 of 6 and one at step 4 of 6
    When the operator opens the Agent Flow panel
    Then the first card shows "Step 3/6" and the second card shows "Step 4/6"

  @scenario:S6
  Scenario Outline: A card with no step in progress shows no step position
    Given an active issue whose plan has 6 steps and <progress>
    When the operator opens the Agent Flow panel
    Then the card shows no "Step" text and still shows its issue, title and attention label
    Examples:
      | progress         |
      | no step started  |
      | every step done  |
