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

  @scenario:S6
  Scenario Outline: A bad line in requests.jsonl is reported by its line and the line after it stays readable
    Given a request "r-1" raised at "2026-10-22T10:00:00Z"
    And line 2 of requests.jsonl is "<line 2>"
    And a request "r-3" raised at "2026-10-22T10:05:00Z"
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the only error is in "requests.jsonl" at line 2, field "<field>", "<message>"
    And the queue lists "r-1", "r-3" in that order
    And the request "r-1" has been waiting "38 min"

    Examples:
      | line 2                  | field | message           |
      | text that is not JSON   | none  | is not valid JSON |
      | a repeat of r-1 later   | id    | must be unique    |

  @scenario:S7
  Scenario: A bad line in responses.jsonl is reported by its line and the answer after it still settles its request
    Given a request "r-1" raised at "2026-10-22T10:00:00Z"
    And a request "r-2" raised at "2026-10-22T10:05:00Z"
    And line 1 of responses.jsonl is text that is not JSON
    And an answer to "r-1"
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the only error is in "responses.jsonl" at line 1, field "none", "is not valid JSON"
    And the queue lists only "r-2"

  @scenario:S8
  Scenario Outline: The queue carries at most 50 requests, the oldest ones, and counts the omitted ones
    Given <pending> pending requests, the file listing the newest first
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue carries the <carried> oldest requests, in queue order
    And <omitted> requests are omitted

    Examples:
      | pending | carried | omitted |
      | 49      | 49      | 0       |
      | 50      | 50      | 0       |
      | 51      | 50      | 1       |
      | 60      | 50      | 10      |

  @scenario:S9
  Scenario: A worktree with no requests file has an empty queue and no error
    Given no requests file
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue is empty
    And 0 requests are omitted
    And the queue has no error

  @scenario:S10
  Scenario Outline: A requests file that cannot be used is reported and the queue is empty
    Given the requests file <state>
    And no answers file
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue is empty
    And 0 requests are omitted
    And the only error is in "requests.jsonl", "<message>"

    Examples:
      | state             | message                    |
      | cannot be read    | cannot be read             |
      | exceeds the limit | exceeds 1048576 characters |

  @scenario:S11
  Scenario: An answers file that cannot be read keeps every request listed and is reported
    Given a request "r-1" raised at "2026-10-22T10:00:00Z"
    And a request "r-2" raised at "2026-10-22T10:05:00Z"
    And the answers file cannot be read
    When the queue is read at "2026-10-22T10:38:00Z"
    Then the queue lists "r-1", "r-2" in that order
    And the only error is in "responses.jsonl", "cannot be read"
