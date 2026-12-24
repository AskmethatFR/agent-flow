# context: Phase 9 panel step detail, age of a verified fact
# origin: #351
@feature:verified-fact-age
Feature: Step detail: how long ago a fact was verified
  Each tool-verified fact shows its age beside its source; a declared claim shows none, because no tool vouched for it.

  @scenario:S1
  Scenario: A verified fact shows how long ago the tool ran
    Given a step whose snapshot lists the verified fact "3 of 5 passed" from "vitest", recorded 2 minutes before the snapshot
    When I open the detail of that step
    Then the step detail lists "3 of 5 passed" with a Verified badge, the source "vitest" and the age "2 min ago"

  @scenario:S2
  Scenario Outline: The age is worded in the largest whole unit
    Given a step whose snapshot lists a verified fact from "vitest", recorded <elapsed> before the snapshot
    When I open the detail of that step
    Then the step detail shows the age "<age>"

    Examples:
      | elapsed            | age        |
      | 0 seconds          | just now   |
      | 59 seconds         | just now   |
      | 60 seconds         | 1 min ago  |
      | 59 minutes         | 59 min ago |
      | 60 minutes         | 1 h ago    |
      | 23 hours           | 23 h ago   |
      | 24 hours           | 1 d ago    |

  @scenario:S3
  Scenario: A mutation fact shows its age too
    Given a step whose snapshot lists the verified fact "8 detected, 2 surviving" from "stryker", recorded 5 minutes before the snapshot
    When I open the detail of that step
    Then the step detail lists that fact with the source "stryker" and the age "5 min ago"

  @scenario:S4
  Scenario: A declared fact never shows an age
    Given a step whose snapshot lists the declared fact "scenario 4 is almost done" from "decisions.jsonl"
    When I open the detail of that step
    Then the step detail lists that fact with a Declared badge and no age

  @scenario:S5
  Scenario: A run time later than the snapshot never shows a negative age
    Given a step whose snapshot lists a verified fact from "vitest", recorded 10 minutes after the snapshot
    When I open the detail of that step
    Then the step detail shows the age "just now"

  @scenario:S6
  Scenario: The age is shown apart and the label is unchanged
    Given a step whose snapshot lists the verified fact "tests: 2/7 PASS" from "vitest", recorded 2 minutes before the snapshot
    When I open the detail of that step
    Then the step detail shows the label "tests: 2/7 PASS" unchanged and the age "2 min ago" as a separate part

  @scenario:S7
  Scenario: A later snapshot shows the older age
    Given a step whose snapshot lists the verified fact "3 of 5 passed" from "vitest", recorded 2 minutes before the snapshot
    When the snapshot is refreshed 2 minutes later and I open the detail of that step
    Then the step detail shows the age "4 min ago"
