# context: Phase 5 drift detection, a proposed step is listed for a human decision
# origin: epic #6
@feature:proposed-step-drift @wip
Feature: A step the agent adds after the plan started is listed to decide
  The core computes a drift item for each proposed step on every snapshot build and never writes it to requests.jsonl. The item is of type added_step, shown as Detected, with the options Approve and Reject. A planned step or the rework of a done step is no drift.

  @scenario:S1
  Scenario: A step proposed after the plan started is listed to decide with Approve and Reject
    Given a plan with steps "s1" done and "s2" in progress
    And the agent adds the step "s3" with the title "Refactor the logger" as proposed
    When the panel polls the snapshot
    Then the To decide queue lists "Refactor the logger" with type "added_step", origin "Detected" and step "s3"
    And the item offers the options "Approve" and "Reject"
    And requests.jsonl is unchanged

  @scenario:S2
  Scenario: A planned step is not listed
    Given a plan with steps "s1" done, "s2" in progress and "s3" todo, all seeded with the plan
    When the panel polls the snapshot
    Then the To decide queue lists no added_step item

  @scenario:S3
  Scenario: A rework of a done step is not listed
    Given a plan with step "s1" done
    And the step "s1" is restarted and becomes the rework step "s1-2"
    When the panel polls the snapshot
    Then the To decide queue lists no added_step item
    And the plan lists "s1" and "s1-2"

  @scenario:S4
  Scenario: The plan rail marks a proposed step Proposed
    Given a plan with steps "s1" in progress and the proposed step "s3" titled "Refactor the logger"
    When I open the panel
    Then the plan rail shows "s3" with the mark "Proposed"
    And the plan rail shows "s1" with no mark
