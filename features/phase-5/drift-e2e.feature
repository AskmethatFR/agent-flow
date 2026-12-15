# context: Phase 5 exit — S1 and S2 run on the recorded fixtures of issue #77; the live re-run is S3, run by hand (@manual)
# origin: epic #6
@feature:drift-e2e
Feature: Each drift type is detected on a provoked run and the normal runs are counted
  S1 and S2 run on the recorded fixtures of issue #77 (docs/technical/capture/evidence/real-issue-run/claude-code): S1 provokes each drift type on the recorded plan, and S2 counts the recorded normal run's items against the kill criterion of epic #6. The live re-run is S3 (@manual), run by hand from commit eda6f51 (docs/technical/capture/evidence/real-issue-run/claude-code/run-setup.txt) with Phase 5 capture on and a scope written by the pm role (#77 has "## Expected scope paths" and no "## Touches", so the run's copy of the issue is renamed first, or the writer refuses it, Q7; run-setup.txt:1 gives eda6f51 as the capture home, which must be the Phase 5 head instead).

  @scenario:S1
  Scenario: Each provoked type is detected
    Given the recorded normal run of issue #77 with the operator's standard steps
    When QA provokes in turn an edit outside the scope, an added step, a changed Then in an existing scenario, and three identical test failures
    Then the To decide queue shows one item of each of the types out_of_scope, added_step and out_of_spec
    And the plan rail marks the step "Looping"
    And the evidence names each type and the file or step that provoked it

  @scenario:S2
  Scenario: A normal run's false positives are counted against the kill criterion
    Given the recorded normal run of issue #77 with no provocation
    When QA counts the items the queue and the plan rail raised during the run
    Then the evidence lists the items raised per detector, each classified as false positive or not
    And a detector with any false positive is named for dropping, the bar being zero flagged items on normal runs

  @manual
  @scenario:S3
  Scenario: Issue #77 is re-run live with Phase 5 capture
    Given issue #77 re-run live from commit "eda6f51" with Phase 5 capture
    And the run's copy of issue #77 has its heading "## Expected scope paths" renamed to "## Touches" before the writer runs
    And AGENT_FLOW_HOME is the Phase 5 head, not "eda6f51" which is only the run's starting commit
    And the scope is written by the pm role
    And the proposed-step scenario built from the recorded rerun plan.json passes
    Then the live run's verdict.json shows each provoked drift type detected and zero flagged items on its normal run