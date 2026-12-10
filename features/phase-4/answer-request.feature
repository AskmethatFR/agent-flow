# context: Phase 4 answer a request, panel form and daemon RPC
# origin: #179
@feature:answer-request
Feature: The human answers a request from the panel and the answer reaches the agent exactly as chosen
  The panel offers each request's options and a free-form answer field. The daemon persists the answer as sent, then runs the delivery path, refuses a malformed answer with no write and no wake, and takes one answer per request.

  @scenario:S1
  Scenario: A typed answer is sent and the panel says it was sent
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And I have opened the panel
    When I send the answer "Use Postgres" to "r-1"
    Then the daemon receives the answer "Use Postgres" for "r-1"
    And the panel shows "Answer sent." under "r-1"

  @scenario:S2
  Scenario Outline: The answer is persisted exactly as sent
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has no agent on that worktree
    When the panel sends the answer <answer> for "dev-a-1"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer <answer>
    And the earlier lines of responses.jsonl are unchanged byte for byte
    And the reply is "answered"

    # Each answer is quoted in its cell: Gherkin trims a cell, and a quote inside the answer is escaped.
    Examples:
      | answer                   |
      | "Use option B"           |
      | "  padded with spaces  " |
      | "say \"hi\" and stop"    |
      | "café ✓ 😀"              |

  @scenario:S3
  Scenario: An answer sent from the panel wakes the idle agent after it is saved
    Given a worktree whose responses.jsonl already has 2 lines
    And the worktree has the request "dev-a-1" in requests.jsonl
    And the host has an idle agent "agent-1" on that worktree
    When the panel sends the answer "Use option B" for "dev-a-1"
    Then the reply is "answered"
    And exactly one send is recorded, to "agent-1"
    And responses.jsonl already held the answer line when the send ran

  @scenario:S4
  Scenario: A request lists its offered options
    Given a plan with step "s4" in progress
    And a pending request "r-2" on "s4" with the options "Option A" and "Option B"
    When I open the panel
    Then the request "r-2" offers the options "Option A" and "Option B"

  @scenario:S5
  Scenario: A request without options offers only the answer field
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    When I open the panel
    Then the request "r-1" offers no option and an answer field

  @scenario:S6
  Scenario: A chosen option is sent exactly as offered
    Given a plan with step "s4" in progress
    And a pending request "r-2" on "s4" with the options "Option A" and "Option B"
    And I have opened the panel
    When I send the option "Option B" to "r-2"
    Then the daemon receives the answer "Option B" for "r-2"

  @scenario:S7
  Scenario: A typed answer replaces a chosen option
    Given a plan with step "s4" in progress
    And a pending request "r-2" on "s4" with the options "Option A" and "Option B"
    And I have opened the panel
    And I have chosen the option "Option B" of "r-2"
    When I send the answer "Something else" to "r-2"
    Then the daemon receives the answer "Something else" for "r-2" and no other answer

  @scenario:S8
  Scenario: A typed answer is kept when the panel polls
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And I have opened the panel
    And I have typed "Use Pos" in the answer of "r-1"
    When the panel polls
    Then the answer field of "r-1" still shows "Use Pos"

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

  @scenario:S11
  Scenario Outline: A refused answer shows its reason as a fixed message
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And the daemon refuses the answer with "<reason>"
    And I have opened the panel
    When I send the answer "Use Postgres" to "r-1"
    Then the panel shows "<message>" under "r-1"

    Examples:
      | reason           | message                                                        |
      | invalid-answer   | The answer must be one line of text, at most 65536 characters. |
      | unknown-worktree | Agent Flow cannot read this workspace.                         |
      | cannot-write     | The answer could not be saved. Try again later.                |

  @scenario:S12
  Scenario: A refused answer stays in its field and is not reported as sent
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And the daemon refuses the answer with "invalid-answer"
    And I have opened the panel
    When I send the answer "Use Postgres" to "r-1"
    Then the answer field of "r-1" still shows "Use Postgres"
    And the panel does not show "Answer sent."

  @scenario:S13
  Scenario: An unreachable daemon shows a retry message and keeps the answer
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And the daemon does not answer the panel
    And I have opened the panel
    When I send the answer "Use Postgres" to "r-1"
    Then the panel shows "The Agent Flow server did not answer. Try again." under "r-1"
    And the answer field of "r-1" still shows "Use Postgres"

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

  @scenario:S17
  Scenario Outline: Sending the same request twice from the panel calls the daemon once
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And I have opened the panel
    And I have sent the answer "Use Postgres" to "r-1" and the daemon <state>
    When I send the answer "Use Postgres" to "r-1" again
    Then the daemon has received one answer for "r-1"

    Examples:
      | state                |
      | has not replied yet  |
      | has replied answered |

  @scenario:S18
  Scenario: A request answered elsewhere shows the already-answered message
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And the daemon refuses the answer with "already-answered"
    And I have opened the panel
    When I send the answer "Use Postgres" to "r-1"
    Then the panel shows "This request has already been answered." under "r-1"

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

  @scenario:S23
  Scenario: An answer saved without a wake says so
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And the daemon replies answered and not delivered
    And I have opened the panel
    When I send the answer "Use Postgres" to "r-1"
    Then the panel shows "Answer saved. The agent was not woken." under "r-1"
    And the panel does not show "Answer sent."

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

  @scenario:S27
  Scenario: A typed answer is kept when one poll gets no answer from the server
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And I have opened the panel
    And I have typed "Use Pos" in the answer of "r-1"
    When one poll gets no answer from the server and the next poll does
    Then the answer field of "r-1" still shows "Use Pos"

  @scenario:S28
  Scenario Outline: The reply to an answer stays on screen after its request leaves the queue
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And the daemon replies <reply>
    And I have opened the panel
    And I have sent the answer "Use Postgres" to "r-1"
    When an answer to "r-1" is written and the panel polls
    Then the To decide queue lists 0 requests
    And the To decide section ends with "Last answer to: Which database?" then "<message>"

    Examples:
      | reply                      | message                                |
      | answered and delivered     | Answer sent.                           |
      | answered and not delivered | Answer saved. The agent was not woken. |

  @scenario:S29
  Scenario: The reply to an answer that left the queue goes at the next send
    Given a plan with step "s4" in progress
    And a pending request "r-1" on "s4" with text "Which database?" and no options
    And a pending request "r-2" on "s4" with text "Which port?" and no options
    And I have opened the panel
    And I have sent the answer "Use Postgres" to "r-1"
    And an answer to "r-1" is written and the panel polls
    When I send the answer "Use 5432" to "r-2"
    Then the panel does not show "Last answer to: Which database?"
