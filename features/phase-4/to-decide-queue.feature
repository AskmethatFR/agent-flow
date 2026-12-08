# context: Phase 4 To decide queue in the panel
# origin: #178
@feature:to-decide-queue
Feature: The panel lists the requests waiting for an answer
  The panel shows a "To decide" section with each pending request, its text, type, step and waiting time, oldest first as the snapshot gives them; an answered request is gone on the next poll.

  @scenario:S1
  Scenario: A pending request is listed with its text, type, step and waiting time
    Given a plan with step "s4" in progress
    And a request "r-1" of type "question" on "s4" with text "Is the link valid on two devices?", waiting 38 minutes
    When I open the panel
    Then the To decide queue shows "Is the link valid on two devices?" with type "question", step "s4" and waiting time "38 min"

  @scenario:S2
  Scenario: The oldest request comes first, whatever the order of the file
    Given a plan with step "s4" in progress
    And a pending request "r-a" raised at 10:20
    And a pending request "r-b" raised at 10:05
    When I open the panel
    Then the To decide queue shows "r-b" before "r-a"

  @scenario:S3
  Scenario: An answered request is gone on the next poll
    Given a plan with step "s4" in progress
    And a pending request "r-1" raised at 10:20
    And a pending request "r-2" raised at 10:30
    And I have opened the panel
    Then the To decide queue shows "r-1" and "r-2"
    When an answer to "r-1" is written and the panel polls
    Then the To decide queue shows only "r-2"

  @scenario:S4
  Scenario: More requests than the queue carries say how many are not shown
    Given a plan with step "s4" in progress
    And 51 pending requests are waiting
    When I open the panel
    Then the To decide queue lists 50 requests
    And the To decide queue ends with the notice "Requests not shown: 1"

  @scenario:S5
  Scenario Outline: A blocking request carries a Blocking marker, a non-blocking one carries none
    Given a plan with step "s4" in progress
    And a request "r-5" on "s4" with text "Approve the rollout?" and blocking <blocking>
    When I open the panel
    Then the To decide queue shows the blocking marker <marker>

    Examples:
      | blocking | marker |
      | true     | shown  |
      | false    | none   |

  @scenario:S6
  Scenario: A bad line in requests.jsonl shows its error and the valid requests stay listed
    Given a plan with step "s4" in progress
    And a pending request "r-1" raised at 10:20
    And the next line of requests.jsonl is text that is not JSON
    And a pending request "r-3" raised at 10:30
    When I open the panel
    Then the panel shows the error row "requests.jsonl · 2 · is not valid JSON"
    And the To decide queue shows "r-1" and "r-3"
    And the To decide section says neither "Requests cannot be read" nor "Nothing to decide."

  @scenario:S7
  Scenario Outline: A requests.jsonl that cannot be read is said so, not shown as nothing to decide
    Given a plan with step "s4" in progress
    And requests.jsonl is <state>
    When I open the panel
    Then the To decide section says "Requests cannot be read"
    And the To decide section does not say "Nothing to decide."

    Examples:
      | state                   |
      | a directory             |
      | one byte over the bound |

  @scenario:S8
  Scenario: A worktree with no requests.jsonl has nothing to decide
    Given a plan with step "s4" in progress
    When I open the panel
    Then the To decide section says "Nothing to decide."
    And the To decide section does not say "Requests cannot be read"

  @scenario:S9
  Scenario: A requests.jsonl whose requests are all answered has nothing to decide
    Given a plan with step "s4" in progress
    And a pending request "r-1" raised at 10:20
    And the request "r-1" is already answered
    When I open the panel
    Then the To decide section says "Nothing to decide."
    And the To decide section does not say "Requests cannot be read"
