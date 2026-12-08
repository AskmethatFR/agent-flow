# context: Phase 4 core queue, order and waiting time
# origin: #176
@feature:queue-core
Feature: Core queue: the requests waiting for an answer, in order, with their waiting time
  Core reads requests.jsonl and responses.jsonl and lists the requests that have no answer yet. Each one carries its type, text, step, role, options and whether it blocks, and how long it has been waiting.

  @scenario:S1
  Scenario: A request with no answer is in the queue with its waiting time
    Given a request "r-1" raised at "2026-10-22T10:00:00Z"
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue lists "r-1" with its type, text, step, role, options and blocking
    And the request "r-1" has been waiting "38 min"

  @scenario:S2
  Scenario: Requests are listed oldest first, ties in file order
    Given a request "r-a" raised at "2026-10-22T10:20:00Z"
    And a request "r-b" raised at "2026-10-22T10:05:00Z"
    And a request "r-c" raised at "2026-10-22T10:20:00Z"
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue lists "r-b", "r-a", "r-c" in that order

  @scenario:S3
  Scenario Outline: A request whose time is not an instant comes last with no waiting time
    Given a request "r-undated" raised at "<at>"
    And a request "r-dated" raised at "2026-10-22T10:00:00Z"
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue lists "r-dated", "r-undated" in that order
    And the request "r-undated" has no waiting time
    And the queue has no error

    Examples:
      | at                  |
      | yesterday           |
      | 2026-10-22T10:00:00 |

  @scenario:S4
  Scenario: An answered request leaves the queue
    Given a request "r-1" raised at "2026-10-22T10:00:00Z"
    And a request "r-2" raised at "2026-10-22T10:05:00Z"
    And an answer to "r-1"
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue lists only "r-2"

  @scenario:S5
  Scenario: A request answered several times leaves the queue with no error
    Given a request "r-1" raised at "2026-10-22T10:00:00Z"
    And an answer to "r-1"
    And an answer to "r-1"
    And an answer to "r-1"
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue is empty
    And the queue has no error
