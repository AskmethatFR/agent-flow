# context: Phase 4 answer a request, panel form and daemon RPC
# origin: #179
@feature:answer-request
Feature: Answer a request: the answer is saved at once, and the wake never holds the reply
  The daemon starts the wake without waiting for the host to settle it, and reads the chosen agent itself just before the send. An agent that is archived, closed, waiting on a permission or cannot be read is not woken, and the reply says whether a send was handed to the host.

  @scenario:S9
  Scenario Outline: An answer of exactly 64 KiB characters is saved whatever its bytes
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has no agent on that worktree
    When the panel sends an answer of 65536 characters "<character>" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and that answer
    And the reply is "answered"

    Examples:
      | character |
      | a         |
      | é         |

  @scenario:S10
  Scenario Outline: A malformed answer is refused, nothing is written and no wake is sent
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the panel sends the malformed answer "<malformed>"
    Then the reply is refused with "invalid-answer"
    And nothing under the worktree or beside it has changed
    And no send is recorded

    Examples:
      | malformed                                |
      | a line feed inside the answer            |
      | a carriage return inside the answer      |
      | a line feed at the end of the answer     |
      | only spaces                              |
      | 65537 characters                         |

  @scenario:S14
  Scenario: An answer to an already answered request is refused, nothing is written and no wake is sent
    Given a worktree whose responses.jsonl already has 2 lines, one of them the answer to "dev-a-1"
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the panel sends the answer "Use option C" for "dev-a-1"
    Then the reply is refused with "already-answered"
    And nothing under the worktree or beside it has changed
    And no send is recorded

  @scenario:S15
  Scenario: Two answers sent at the same moment save one and wake once
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the panel sends the answer "Use option B" for "dev-a-1" twice at the same moment
    Then one reply is "answered" and the other is refused with "already-answered"
    And responses.jsonl holds exactly one line with the id "dev-a-1"
    And exactly one send is recorded, to "agent-1"

  @scenario:S16
  Scenario: A line that fails the contract is not an answer
    Given a worktree whose responses.jsonl holds a line for "dev-a-1" that fails the contract
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has no agent on that worktree
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered"

  @scenario:S19
  Scenario: A wake the host never settles does not hold the reply
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    And the host never settles the send
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then the reply is "answered"
    And responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And exactly one send is recorded, to "agent-1"

  @scenario:S20
  Scenario: An archived agent is not woken and the reply says so
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an archived agent "agent-1" on that worktree
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered" and not delivered
    And no send is recorded

  @scenario:S21
  Scenario: A closed agent is not woken and the reply says so
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has a closed agent "agent-1" on that worktree
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered" and not delivered
    And no send is recorded

  @scenario:S22
  Scenario Outline: An agent that cannot be read just before the send is not woken
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host lists an idle agent "agent-1" on that worktree
    And the host's own read of "agent-1" <read>
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered" and not delivered
    And no send is recorded

    Examples:
      | read                    |
      | fails with a host error |
      | finds no agent          |

  @scenario:S24
  Scenario Outline: An agent whose own read has no usable permission list is not woken
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree whose own read has pending permissions <value>
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered" and not delivered
    And no send is recorded

    Examples:
      | value   |
      | missing |
      | null    |

  @scenario:S25
  Scenario Outline: A host read that never settles does not hold the reply
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    And the host never settles <read>
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the reply is "answered" and not delivered
    And no send is recorded

    Examples:
      | read                           |
      | the agent listing              |
      | its own read of the agent      |

  @scenario:S26
  Scenario: A workspace lookup that never settles is refused and nothing is written
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    And the host never settles the workspace lookup
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then the reply is refused with "unknown-worktree"
    And nothing under the worktree or beside it has changed
    And no send is recorded
