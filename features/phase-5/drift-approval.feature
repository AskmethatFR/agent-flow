# context: Phase 5 drift detection, a drift item is settled only by an answer the daemon recorded
# origin: epic #6
@feature:drift-approval
Feature: A drift item is cleared only by an answer sent from the panel
  An answer counts for a drift item only when the daemon's host record, kept outside the worktree, holds it. A line written by hand in responses.jsonl clears nothing. The reserved id prefix "drift:" is refused in requests.jsonl, so an agent request cannot launder an approval.

  @scenario:S1 @wip
  Scenario: An answer sent from the panel clears the drift item
    Given a plan with step "s2" in progress
    And a detected drift item "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486" on "s3"
    And I have opened the panel
    When I send the answer "Approve" to "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"
    Then responses.jsonl holds one new line with the id "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486" and the answer "Approve"
    And the host record holds the answer "Approve" for "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"
    And the next poll no longer lists "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"

  @scenario:S2 @wip
  Scenario: A hand-written answer line does not clear it
    Given a detected drift item "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486" on "s3"
    And the host record holds no answer for "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"
    And a line with the id "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486" and the answer "Approve" was appended to responses.jsonl by hand
    When the panel polls the snapshot
    Then the To decide queue still lists "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"

  @scenario:S3 @wip
  Scenario: A drift item answered by hand can still be answered from the panel
    Given a detected drift item "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486" on "s3"
    And a line with the id "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486" was appended to responses.jsonl by hand
    When I send the answer "Reject" to "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"
    Then the reply is "answered"
    And the host record holds the answer "Reject" for "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"
    And the next poll no longer lists "drift:added_step:3f9a1c0e7b2d4f68a1c5e9d3b7f20486"

  @scenario:S4 @wip
  Scenario: A request line with a reserved drift id is refused and not listed
    Given a plan with step "s2" in progress
    And requests.jsonl holds a line with the id "drift:out_of_scope:aa11bb22cc33dd44ee55ff6600778899" and the type "question"
    When the panel polls the snapshot
    Then the snapshot carries one error naming line 1 of requests.jsonl
    And the To decide queue does not list "drift:out_of_scope:aa11bb22cc33dd44ee55ff6600778899"
