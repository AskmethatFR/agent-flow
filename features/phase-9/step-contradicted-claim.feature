# context: Phase 9 panel step detail, a done claim contradicted by its latest failed run
# origin: #367
@feature:step-contradicted-claim
Feature: A done step whose latest run failed shows a Contradicted fact

  @scenario:S1
  Scenario Outline: A done step whose latest run failed shows a Contradicted fact
    Given a step marked done whose latest <tool> run read "<run>"
    When the operator selects the step in the Agent Flow panel
    Then the step detail shows a Contradicted fact "Marked done, but the latest run failed: <run>" with source <tool>
    And the run's own Verified fact still shows
    Examples:
      | tool        | run                       |
      | vitest      | 3 of 5 passed             |
      | vitest      | 5 of 5 passed, run failed |
      | cucumber-js | 2 of 4 passed             |

  @scenario:S2
  Scenario Outline: A step with no failed latest run on a done claim shows no Contradicted fact
    Given <situation>
    When the operator selects the step in the Agent Flow panel
    Then the step detail shows no Contradicted fact
    Examples:
      | situation                                                         |
      | a step still in progress whose latest vitest run failed           |
      | a step marked done whose latest vitest run passed                 |
      | a step marked done that ran no tool                               |
      | a step marked done whose only run is a Stryker run with survivors |
      | a failed vitest run that matched no step, and a step marked done  |

  @scenario:S3
  Scenario: A later passing run lifts the contradiction
    Given a step marked done whose vitest run failed and whose next vitest run passed
    When the operator selects the step in the Agent Flow panel
    Then the step detail shows no Contradicted fact

  @scenario:S4
  Scenario: Each tool is judged by its own latest run
    Given a step marked done whose latest vitest run failed and whose later cucumber-js run passed
    When the operator selects the step in the Agent Flow panel
    Then the step detail shows one Contradicted fact, with source vitest

  @scenario:S5
  Scenario: The step row carries the contradiction mark, on that step only
    Given a plan with two steps marked done, only one with a failed latest run
    When the operator opens the Agent Flow panel
    Then "1 claim contradicted" shows on the contradicted step and on no other step
