# context: Phase 4 queue in the polled snapshot
# origin: #178
@feature:queue-rpc
Feature: The polled snapshot carries the requests waiting for an answer
  The daemon reads requests.jsonl and responses.jsonl of the worktree and the snapshot the panel polls carries its pending requests, in core order with their waiting time, also when plan.json is rejected.

  @scenario:S1
  Scenario: A pending request reaches the snapshot with its waiting time
    Given a worktree has the step "dev-a" in progress
    And the requests file of that worktree has a request "r-1" raised at "2026-11-01T09:22:00Z"
    When the panel asks for the snapshot of that worktree without agents
    Then the snapshot queue lists "r-1" with its type, text, step, role, options and blocking
    And the queued request "r-1" of the snapshot has been waiting "38 min"
    And the snapshot has no error
    And the snapshot does not flag the requests as unreadable

  @scenario:S2
  Scenario: An answered request leaves the queue
    Given a worktree has the step "dev-a" in progress
    And the requests file of that worktree has a request "r-1" raised at "2026-11-01T09:22:00Z"
    And the requests file of that worktree has a request "r-2" raised at "2026-11-01T09:30:00Z"
    And the answers file of that worktree has an answer to "r-1"
    When the panel asks for the snapshot of that worktree without agents
    Then the snapshot queue lists only "r-2"

  @scenario:S3
  Scenario: A plan.json that is not JSON keeps the queue
    Given a worktree has the step "dev-a" in progress
    And the plan of that worktree is text that is not JSON
    And the requests file of that worktree has a request "r-1" raised at "2026-11-01T09:22:00Z"
    When the panel asks for the snapshot of that worktree without agents
    Then the snapshot queue lists only "r-1"
    And the snapshot has exactly one error labelled "plan.json"

  @scenario:S4
  Scenario Outline: A requests file that cannot be used is refused and the queue stays empty
    Given a worktree has the step "dev-a" in progress
    And the requests file of that worktree is <state>
    When the panel asks for the snapshot of that worktree without agents
    Then the plan steps of the snapshot are intact
    And the snapshot queue is empty
    And the snapshot flags the requests as unreadable
    And the snapshot has the single error "requests.jsonl" saying "<message>"

    Examples:
      | state                                    | message                    |
      | a directory                              | cannot be read             |
      | a symlink to a file outside the worktree | cannot be read             |
      | a hard link                              | cannot be read             |
      | one byte over the bound                  | exceeds 1048576 characters |

  @scenario:S5
  Scenario: An answers file that cannot be read keeps the requests listed
    Given a worktree has the step "dev-a" in progress
    And the requests file of that worktree has a request "r-1" raised at "2026-11-01T09:22:00Z"
    And the requests file of that worktree has a request "r-2" raised at "2026-11-01T09:30:00Z"
    And the answers file of that worktree is a directory
    When the panel asks for the snapshot of that worktree without agents
    Then the snapshot queue lists "r-1" and "r-2" in that order
    And the snapshot has the single error "responses.jsonl" saying "cannot be read"
