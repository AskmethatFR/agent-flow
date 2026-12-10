# context: Phase 5 exit, each drift type provoked on a real run and the false positives of normal runs counted, run by hand
# origin: epic #6
@feature:drift-e2e @manual @wip
Feature: Each drift type is detected on a provoked run and the normal runs are counted
  QA runs a real issue by hand. It provokes each drift type once and runs the normal scenarios, then counts every item the queue raised in the normal runs against the kill criterion of epic #6.

  @scenario:S1
  Scenario: Each provoked type is detected
    Given a real issue followed from the panel with its scope written by the pm role
    When QA provokes in turn an edit outside the scope, an added step, a changed Then in an existing scenario, and three identical test failures
    Then the To decide queue shows one item of each of the types out_of_scope, added_step and out_of_spec
    And the plan rail marks the step "Looping"
    And the evidence names each type, the file or step that provoked it and the seconds until it showed

  @scenario:S2
  Scenario: A normal run's false positives are counted against the kill criterion
    Given the two recorded real runs and the normal scenarios of phase 5
    When QA runs each of them with no provocation
    Then the evidence lists the items raised per detector, each classified as false positive or not
    And a detector whose false positives exceed the epic bar is named for dropping
