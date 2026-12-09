# context: Phase 4 daemon, the human answer is persisted, then the agent is woken
# origin: #177
@feature:answer-delivery
Feature: Answer delivery: the answer is written to responses.jsonl, then the waiting agent is woken
  The daemon appends the human answer to the worktree's responses.jsonl through one confined writer, before any wake is sent. When no agent works on the worktree the answer is only persisted.

  @scenario:S1
  Scenario Outline: An answer on a worktree with no agent is appended to responses.jsonl and no wake is sent
    Given a worktree whose responses.jsonl <state>
    And the host has no agent on that worktree
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the earlier lines of responses.jsonl are unchanged byte for byte
    And the reply is "answered"
    And no send is recorded

    Examples:
      | state               |
      | is absent           |
      | already has 2 lines |

  @scenario:S2
  Scenario Outline: An unsafe target is refused, nothing is written and no wake is sent
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the target is made unsafe by "<unsafe target>"
    And the host has an idle agent "agent-1" on that worktree
    When the human answers "dev-a-1" with "Use option B"
    Then the reply is refused with "cannot-write"
    And nothing under the worktree or beside it has changed
    And no send is recorded

    Examples:
      | unsafe target                                   |
      | responses.jsonl is a symlink to an outside file |
      | responses.jsonl is a FIFO                       |
      | responses.jsonl has a second hard link          |
      | responses.jsonl is already at the size bound    |
      | .agent-flow is a symlink to an outside folder   |

  @scenario:S3
  Scenario: An unknown workspace is refused, nothing is written and no wake is sent
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host does not know the workspace
    And the host has an idle agent "agent-1" on that worktree
    When the human answers "dev-a-1" with "Use option B"
    Then the reply is refused with "unknown-worktree"
    And nothing under the worktree or beside it has changed
    And no send is recorded

  @scenario:S4
  Scenario Outline: A malformed answer is refused, nothing is written and no wake is sent
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the human sends the malformed answer "<malformed>"
    Then the reply is refused with "invalid-answer"
    And nothing under the worktree or beside it has changed
    And no send is recorded

    Examples:
      | malformed                                    |
      | an empty answer                              |
      | an id with a character outside the pattern   |
      | an id of 65 characters                       |
      | an extra key                                 |
      | a non-string answer                          |
      | an answer over 64 KiB                        |

  @scenario:S5
  Scenario: An idle agent receives the fixed wake, only after the answer is saved
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the human answers "dev-a-1" with "sentinel-answer-4f7c"
    Then the reply is "answered"
    And exactly one send is recorded, to "agent-1"
    And the sent text is "agent-flow: a response to request dev-a-1 is available; read it from responses.jsonl"
    And the send options are exactly "steer" and the message id "dev-a-1"
    And the answer "sentinel-answer-4f7c" appears nowhere in the call
    And responses.jsonl already held the answer line when the send ran

  @scenario:S6
  Scenario Outline: A request that is absent or fails the contract gets no wake, and the answer is saved
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree requests.jsonl is "<requests>"
    And the host has an idle agent "agent-1" on that worktree
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered"
    And no send is recorded

    Examples:
      | requests                                       |
      | is missing                                     |
      | holds only another id                          |
      | holds the id on a line that fails the contract |
      | is a symlink to a valid outside file           |
      | is over the size bound                         |

  @scenario:S7
  Scenario: Only the most recently updated agent on the worktree is woken
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has these agents:
      | agent     | worktree         | updated              |
      | agent-old | that worktree    | 2026-12-08T08:00:00Z |
      | agent-new | that worktree    | 2026-12-08T09:00:00Z |
      | agent-far | another worktree | 2026-12-08T09:30:00Z |
    When the human answers "dev-a-1" with "Use option B"
    Then the reply is "answered"
    And exactly one send is recorded, to "agent-new"

  @scenario:S8
  Scenario: An agent on another worktree only is not woken, and the answer is saved
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has these agents:
      | agent     | worktree         | updated              |
      | agent-far | another worktree | 2026-12-08T09:30:00Z |
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered"
    And no send is recorded

  @scenario:S9
  Scenario Outline: An agent waiting on a permission is not woken, and the answer is saved
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has the agent "agent-1" on that worktree whose own read reports "<host state>"
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered"
    And no send is recorded

    Examples:
      | host state                                           |
      | a pending permission                                 |
      | the attention reason permission                      |
      | pending permissions that are neither a list nor null |

  @scenario:S10
  Scenario Outline: A rejected wake is not retried and the answer is kept
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    And the host rejects the send with "<rejection>"
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered"
    And exactly one send is recorded, to "agent-1"
    And the send options are exactly "steer" and the message id "dev-a-1"
    And the reply carries no text of the rejection

    Examples:
      | rejection                     |
      | agent_request_key_conflict    |
      | agent_request_outcome_unknown |
      | an unrelated host error       |

  @scenario:S11
  Scenario Outline: A failed agent listing keeps the answer saved, sends nothing and replies answered
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    And the host fails the agent listing with "<listing>"
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered"
    And no send is recorded
    And the reply carries no text of the listing failure

    Examples:
      | listing                             |
      | a host error                        |
      | a refusal for lack of permission    |

  @scenario:S12
  Scenario: A request whose id is made only of dots gets no wake, and the answer is saved
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request ".." in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the human answers ".." with "Use option B"
    Then responses.jsonl holds one new line with the id "..", the clock time and the answer "Use option B"
    And the reply is "answered"
    And no send is recorded
