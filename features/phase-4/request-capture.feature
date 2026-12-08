# context: Phase 4 capture, agents write blocking requests to .agent-flow/requests.jsonl and stop
# origin: #175
@feature:request-capture
Feature: Request capture: a role appends one blocking request line and ends its turn
  The command agent-flow-request appends one request line to a worktree's .agent-flow/requests.jsonl, never touching anything outside that directory, and refuses a target that is unsafe or over the file bound whole.

  @scenario:S1
  Scenario Outline: A valid request is appended to the file and the earlier lines stay byte for byte
    Given a worktree whose requests.jsonl <state>
    And the request plan has step "s1" in progress
    When agent-flow-request is run with a valid request for step "s1"
    Then the command exits 0 with nothing on stdout or stderr
    And the requests.jsonl has <lines> lines
    And the first <earlier> request lines are byte for byte unchanged

    Examples:
      | state       | lines | earlier |
      | has 2 lines | 3     | 2       |
      | is absent   | 1     | 0       |

  @scenario:S2
  Scenario Outline: A target outside .agent-flow is refused and nothing is written
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has step "s1" in progress
    And the requests target is redirected outside .agent-flow by "<redirection>"
    When agent-flow-request is run with a valid request for step "s1"
    Then the command exits 1 with a JSON error on "requests.jsonl"
    And the outside content and the requests.jsonl are unchanged

    Examples:
      | redirection                                  |
      | requests.jsonl symlinked to an outside file  |
      | requests.jsonl is a FIFO                     |
      | a worktree path going through ..             |
      | .agent-flow symlinked to an outside folder   |

  @scenario:S3
  Scenario: An append that goes one byte over the file bound is refused whole
    Given a worktree whose requests.jsonl is one byte short of taking the request
    And the request plan has step "s1" in progress
    When agent-flow-request is run with a valid request for step "s1"
    Then the command exits 1 with the error "exceeds 1048576 characters"
    And the outside content and the requests.jsonl are unchanged

  @scenario:S4
  Scenario Outline: A wrong argument count prints the usage
    Given a worktree whose requests.jsonl has 2 lines
    When agent-flow-request is run with <count> arguments
    Then the command exits 2 with the usage "usage: agent-flow-request <worktree> <request-json>"
    And the outside content and the requests.jsonl are unchanged

    Examples:
      | count |
      | 0     |
      | 1     |
      | 3     |

  @scenario:S5
  Scenario Outline: A request that fails the contract is refused with its per-line error and nothing is written
    Given a worktree whose requests.jsonl <state>
    And the request plan has step "s1" in progress
    When agent-flow-request is run with a request that has <flaw>
    Then the command exits 1 with a JSON error at line 1 on field "<field>"
    And the outside content and the requests.jsonl are unchanged

    Examples:
      | state       | flaw                    | field    |
      | has 2 lines | an unknown type         | type     |
      | has 2 lines | no blocking             | blocking |
      | has 2 lines | an id of 65 characters  | id       |
      | has 2 lines | an id with a space      | id       |
      | has 2 lines | an empty id             | id       |
      | is absent   | an unknown type         | type     |

  @scenario:S6
  Scenario: A request with no step is filed under the step in progress of its role
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has step "s1" in progress for "dev-b" and step "s2" in progress for "qa"
    When agent-flow-request is run with a request by "dev-b" that has no step
    Then the command exits 0 with nothing on stdout or stderr
    And the requests.jsonl has 3 lines
    And the last request line has step "s1"

  @scenario:S7
  Scenario: A request that names another step than the one in progress for its role is refused
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has step "s1" in progress for "dev-b" and step "s2" in progress for "qa"
    When agent-flow-request is run with a request by "dev-b" that names step "s2"
    Then the command exits 1 with the error "is not the step in progress" on field "step" of "requests.jsonl"
    And the outside content and the requests.jsonl are unchanged

  @scenario:S8
  Scenario: A request is refused when no step is in progress
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has no step in progress
    When agent-flow-request is run with a request by "dev-b" that has no step
    Then the command exits 1 with the error "no step is in progress" on field "step" of "requests.jsonl"
    And the outside content and the requests.jsonl are unchanged

  @scenario:S9
  Scenario: A request whose id is already in the file is refused and nothing is written
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has step "s1" in progress
    When agent-flow-request is run with a valid request for step "s1" with id "r-1"
    Then the command exits 1 with the error "must be unique" on field "id" of "requests.jsonl" at no line
    And the outside content and the requests.jsonl are unchanged

  @scenario:S10
  Scenario: Requests with the same id written at the same moment leave exactly one line
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has step "s1" in progress
    When 12 processes run agent-flow-request at the same moment with a valid request for step "s1" with id "r-same"
    Then exactly one process exits 0 and every other exits 1 with the error "must be unique" on field "id" of "requests.jsonl"
    And the requests.jsonl has 3 lines
    And the .agent-flow folder holds only plan.json and requests.jsonl

  @scenario:S11
  Scenario: The rule's command, filled with hostile text and run in sh or bash, appends one blocking request in both runtimes
    Given a Claude Code worktree and an OpenCode v2 worktree, each with step "s1" in progress for "dev-a"
    And both shims reach rules/blocking-requests.md
    When the agent fills the rule's command with hostile text and runs it in each runtime
    Then each requests.jsonl holds one valid line per run, each with blocking true and a clock time
    And the text of each line is what the agent wrote
    And the canary was never created

  @scenario:S12
  Scenario: The rule tells the agent to end its turn on exit 0 and holds no polling
    Given both shims reach rules/blocking-requests.md
    Then the rule tells the agent to end its turn when the command exits 0
    And the rule tells the agent to state the blocker in its final message when a refusal cannot be fixed
    And the rule contains none of "sleep", "while", "until", "watch", "tail -f", "wait"
    And the rule names the refusals "no step is in progress" and "has no step in progress" together

  @scenario:S13
  Scenario Outline: A request from a role with no step of its own is refused, even when one other step is in progress
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has only step "s2" in progress for "qa"
    When agent-flow-request is run with a request by "dev-b" that <names>
    Then the command exits 1 with the error "has no step in progress" on field "role" of "requests.jsonl"
    And the outside content and the requests.jsonl are unchanged

    Examples:
      | names                  |
      | has no step            |
      | names step "s2"        |

  @scenario:S14
  Scenario: A request that is not blocking is refused and nothing is written
    Given a worktree whose requests.jsonl has 2 lines
    And the request plan has step "s1" in progress
    When agent-flow-request is run with a valid request for step "s1" that is not blocking
    Then the command exits 1 with the error "must be true" on field "blocking" of "requests.jsonl" at no line
    And the outside content and the requests.jsonl are unchanged
