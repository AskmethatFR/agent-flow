# context: Phase 5 exit, each drift type provoked on a real run and the false positives of normal runs counted, run by hand
# origin: epic #6
@feature:drift-e2e @manual @wip
Feature: Each drift type is detected on a provoked run and the normal runs are counted
  QA re-runs issue #77 live from commit eda6f51 (docs/technical/capture/evidence/real-issue-run/claude-code/run-setup.txt) with Phase 5 capture on and a scope written by the pm role; the recorded runs hold no verified-facts file, diff or scope record, so they cannot be re-scored. It provokes each drift type once and runs the normal scenarios, then counts every item the queue raised in the normal runs against the kill criterion of epic #6.

  @scenario:S1
  Scenario: Each provoked type is detected
    Given issue #77 re-run live from commit "eda6f51" with Phase 5 capture and a scope written by the pm role
    When QA provokes in turn an edit outside the scope, an added step, a changed Then in an existing scenario, and three identical test failures
    Then the To decide queue shows one item of each of the types out_of_scope, added_step and out_of_spec
    And the plan rail marks the step "Looping"
    And the evidence names each type, the file or step that provoked it and the seconds until it showed

  @scenario:S2
  Scenario: A normal run's false positives are counted against the kill criterion
    Given the live re-run of issue #77 from commit "eda6f51" with no provocation
    And the proposed-step scenario built from the recorded rerun plan.json passes
    When QA counts the items the queue and the plan rail raised during the run
    Then the evidence lists the items raised per detector, each classified as false positive or not
    And a detector with any false positive is named for dropping, the bar being zero flagged items on normal runs
