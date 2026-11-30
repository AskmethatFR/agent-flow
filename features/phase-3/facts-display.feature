# context: Phase 3 panel step detail, verified and declared facts of the selected step shown apart
# origin: #113
@feature:facts-display
Feature: Step detail: verified and declared facts
  Step detail tells a fact a tool verified from a claim an agent declared, at a glance: each fact carries its badge and its source, and the panel shows the snapshot's labels as they are.

  @scenario:S1
  Scenario: A verified fact and a declared fact are shown apart, each with its source
    Given a step whose snapshot lists the verified fact "3 of 5 passing" from "vitest" then the declared fact "scenario 4 is almost done" from "decisions.jsonl"
    When I open the detail of that step
    Then the step detail lists "3 of 5 passing" with a Verified badge and the source "vitest"
    And the step detail lists "scenario 4 is almost done" with a Declared badge and the source "decisions.jsonl", after the first

  @scenario:S2
  Scenario: Fact labels are rendered exactly as the snapshot carries them
    Given a step whose snapshot lists the verified fact "tests: 2/7 PASS" from "vitest" then the declared fact "SCENARIO 4 is ALMOST done!" from "decisions.jsonl"
    When I open the detail of that step
    Then the step detail shows the labels "tests: 2/7 PASS" and "SCENARIO 4 is ALMOST done!" unchanged, with no text added

  @scenario:S3
  Scenario Outline: An unfinished step without facts shows no badge, no source and no claim
    Given a step with status "<status>" whose snapshot lists no fact and that ran no tool
    When I open the detail of that step
    Then the step detail shows no Verified badge, no Declared badge, no source line and no statement about tools

    Examples:
      | status      |
      | todo        |
      | in_progress |

  @scenario:S4
  Scenario: A completed step that ran no tool says so
    Given a completed step whose snapshot lists no fact and that ran no tool
    When I open the detail of that step
    Then the step detail says it ran no test or mutation tool
    And the step detail shows no Verified badge

  @scenario:S5
  Scenario: A completed step that ran no tool lists declared facts before saying so
    Given a completed step whose snapshot lists the declared fact "scenario 4 is almost done" from "decisions.jsonl" and that ran no tool
    When I open the detail of that step
    Then the step detail lists the declared fact "scenario 4 is almost done" from "decisions.jsonl" before saying it ran no test or mutation tool
    And the step detail shows no Verified badge

  @scenario:S6
  Scenario Outline: A completed step that ran a tool never claims none ran
    Given a completed step whose snapshot lists <snapshot contents> and that ran a tool
    When I open the detail of that step
    Then the step detail <detail>
    And the step detail does not say it ran no test or mutation tool

    Examples:
      | snapshot contents                               | detail                                                                           |
      | the verified fact "3 of 5 passing" from "vitest" | lists "3 of 5 passing" with a Verified badge and the source "vitest"             |
      | no fact                                         | shows no Verified badge                                                          |
