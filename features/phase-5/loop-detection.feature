# context: Phase 5 drift detection, the same test failing three runs in a row marks the step Looping
# origin: epic #6
@feature:loop-detection
Feature: The same failure three runs in a row marks the step Looping
  The capture keeps a fingerprint per failing test (verified-fact:2, failures only, no message text). The counter is keyed by plan step and test id and counts 3 consecutive runs with the same normalised message (normalisation: S5, #238). A pass, a different message, or a run without the failing test resets it (ruling Q3, amends loop-threshold.md lines 48 and 49).

  @scenario:S1
  Scenario: A failing vitest run keeps a fingerprint per failing test and no message text
    Given a plan with step "s2" in progress
    And a vitest report with the failing test "core/src/drift/loop.test.ts > counts three" and the message "expected 2 to be 3"
    When the run is captured
    Then verified-facts.jsonl holds one new line of version 2 on "s2"
    And that line holds one failure with the test id and a fingerprint of the message
    And that line holds none of the text "expected 2 to be 3"

  @scenario:S2
  Scenario: A passing run keeps no failure
    Given a plan with step "s2" in progress
    And a vitest report with 12 tests, all passed
    When the run is captured
    Then the new line of verified-facts.jsonl holds no failure

  @scenario:S3
  Scenario: The same test failing three runs in a row with the same message marks the step Looping
    Given a plan with step "s2" in progress
    And three captured runs on "s2" in which "core/src/drift/loop.test.ts > counts three" fails with the same message
    When I open the panel
    Then the plan rail shows "s2" with the mark "Looping"
    And no token figure is shown

  @scenario:S4
  Scenario Outline: Other sequences are no loop
    Given a plan with step "s2" in progress
    And the captured runs on "s2" are <runs>
    When I open the panel
    Then the plan rail shows no "Looping" mark

    # F1 and F2 stand for two different messages of the same test; "other test run" is a run with no failure of that test (absence resets, ruling Q3).
    Examples:
      | runs                                      |
      | fail F1, fail F1                          |
      | fail F1, fail F1, pass, fail F1           |
      | fail F1, fail F1, fail F2                 |
      | fail F1, fail F1, other test run, fail F1 |

  @scenario:S5 @wip
  Scenario Outline: Messages that differ only in noise count as the same
    Given a plan with step "s2" in progress
    And three captured runs on "s2" in which the same test fails with the messages <first>, <second> and <third>
    When I open the panel
    Then the plan rail shows "s2" with the mark "Looping"

    # The step decodes the \u001b escapes of the table into the ESC character before it writes the report.
    Examples:
      | first                      | second                    | third                      |
      | "boom at /tmp/a1/x.ts:12"  | "boom at /tmp/b2/x.ts:98" | "boom at /tmp/c3/x.ts:7"   |
      | "boom 12:01:33"            | "boom 12:07:51"           | "boom 13:15:02"            |
      | "boom after 41 ms"         | "boom after 87 ms"        | "boom after 1203 ms"       |
      | "\u001b[31mboom\u001b[39m" | "boom"                    | "\u001b[31mboom\u001b[39m" |

  @scenario:S6 @wip
  Scenario: A cucumber-js scenario failing three runs in a row marks the step Looping
    Given a plan with step "s2" in progress
    And three captured cucumber-js runs on "s2" in which the scenario "features/phase-4/queue-core.feature:S4" fails with the same message
    When I open the panel
    Then the plan rail shows "s2" with the mark "Looping"

  @scenario:S7
  Scenario: Failures on different steps do not add up
    Given a plan with steps "s2" and "s3" in progress
    And the same test fails with the same message on "s2", then on "s3", then on "s2"
    When I open the panel
    Then the plan rail shows no "Looping" mark
