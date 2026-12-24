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

  @scenario:S3
  Scenario Outline: The header shows the worktree branch of the displayed issue
    Given the displayed issue "#142" runs in a worktree on branch "feat/magic-link" and the layout is <layout>
    When the operator opens the Agent Flow panel
    Then the header shows "#142 · worktree feat/magic-link"

    Examples:
      | layout  |
      | wide    |
      | compact |

  @scenario:S4
  Scenario Outline: A branch that cannot be read leaves the header with the issue only
    Given the displayed issue "#142" runs in a worktree where <branch read>
    When the operator opens the Agent Flow panel
    Then the header shows "#142" with no worktree text and no error

    Examples:
      | branch read              |
      | the checkout is detached |
      | git is not installed     |
      | git fails to answer      |

  @scenario:S5
  Scenario: A hostile branch name is shown as safe bounded text
    Given the displayed issue runs in a worktree whose branch name has control characters and 300 code points
    When the operator opens the Agent Flow panel
    Then the header shows the branch with control characters stripped and bounded to 200 code points
    And the issue and title are still readable
