# context: Phase 3 capture, the verified-facts file written when a tool run ends
# origin: #125
@feature:fact-capture
Feature: Capture: verified facts are kept in a sixth contract file
  Every tool run the capture host observes leaves one line in `.agent-flow/verified-facts.jsonl`, so a fact outlives the run. The file is a frozen contract file like the five before it: the contract check accepts it and still refuses any other name.

  @scenario:S1
  Scenario Outline: A qa subagent's tool run leaves one fact on its step
    Given a plan whose step "1" is in progress for the role qa
    When a subagent of type "<agentType>" runs "<command>" and it ends <outcome>, <run>
    Then verified-facts.jsonl holds one <tool> line on step "1", attachment role, role qa, roleFrom host, with <fact>
    And the whole verified-facts.jsonl passes the contract check

    Examples: vitest
      | agentType       | command                                                                | outcome | run                 | tool   | fact                              |
      | qa              | npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json | passing | 3 of 3 tests passed | vitest | 3 passed of 3 and 0 failed suites |
      | qa              | npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json | failing | 2 of 3 tests passed | vitest | 2 passed of 3 and 1 failed suites |
      | agentic-team:qa | npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json | passing | 3 of 3 tests passed | vitest | 3 passed of 3 and 0 failed suites |

    Examples: vitest, the plain form the tool configuration captures
      | agentType       | command                                          | outcome | run                 | tool   | fact                              |
      | qa              | npx vitest run capture/shared/src/fact-append    | passing | 3 of 3 tests passed | vitest | 3 passed of 3 and 0 failed suites |
      | qa              | npx vitest run --project=core                    | failing | 2 of 3 tests passed | vitest | 2 passed of 3 and 1 failed suites |
      | agentic-team:qa | AGENT_FLOW_ROLE=qa npx vitest run core/src/drift | passing | 3 of 3 tests passed | vitest | 3 passed of 3 and 0 failed suites |

    Examples: cucumber-js
      | agentType       | command                                                                                   | outcome | run                     | tool        | fact                              |
      | qa              | npx cucumber-js --format json:reports/cucumber/cucumber.json                              | passing | 3 of 3 scenarios passed | cucumber-js | 3 passed of 3 and 0 failed suites |
      | qa              | npx cucumber-js --format json:reports/cucumber/cucumber.json                              | failing | 2 of 3 scenarios passed | cucumber-js | 2 passed of 3 and 0 failed suites |
      | agentic-team:qa | cucumber-js features/phase-3 --tags @smoke --format json:reports/cucumber/cucumber.json | passing | 3 of 3 scenarios passed | cucumber-js | 3 passed of 3 and 0 failed suites |

    Examples: cucumber-js, the plain form the tool configuration captures
      | agentType       | command                                           | outcome | run                     | tool        | fact                              |
      | qa              | npx cucumber-js                                   | passing | 3 of 3 scenarios passed | cucumber-js | 3 passed of 3 and 0 failed suites |
      | qa              | npx cucumber-js features/phase-3                  | failing | 2 of 3 scenarios passed | cucumber-js | 2 passed of 3 and 0 failed suites |
      | qa              | npx cucumber-js --tags @smoke                     | passing | 3 of 3 scenarios passed | cucumber-js | 3 passed of 3 and 0 failed suites |
      | agentic-team:qa | AGENT_FLOW_ROLE=qa npx cucumber-js --tags @smoke  | passing | 3 of 3 scenarios passed | cucumber-js | 3 passed of 3 and 0 failed suites |

    Examples: Stryker
      | agentType | command                                                       | outcome | run                                 | tool    | fact                        |
      | qa        | npx stryker run --mutate core/src/snapshot/mutation-report.ts | failing | 47 mutants detected and 1 surviving | stryker | 47 detected and 1 surviving |

  @scenario:S2
  Scenario: Two vitest runs leave two facts, in run order
    Given a plan whose step "1" is in progress for the role qa
    And a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    When a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends failing, 2 of 5 tests passed
    Then verified-facts.jsonl holds two lines in run order, on step "1", the first with 3 passed of 3 and 0 failed suites, the second with 2 passed of 5 and 1 failed suites
    And the whole verified-facts.jsonl passes the contract check

  @scenario:S3
  Scenario Outline: A run with no matching step leaves an unattached fact
    Given <plan>
    When <runner> runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    Then verified-facts.jsonl holds one line on no step, attachment unattached, role <role>, roleFrom <roleFrom>, with 3 passed of 3 and 0 failed suites
    And the whole verified-facts.jsonl passes the contract check
    And the host record holds that line

    Examples:
      | plan                                                                                 | runner                        | role | roleFrom |
      | a plan whose steps "1" for the role dev-a and "2" for the role dev-b are in progress | a subagent of type "qa"       | qa   | host     |
      | a plan whose steps "1" for the role dev-a and "2" for the role dev-b are in progress | the main session              | null | null     |
      | a plan whose steps "1" for the role dev-a and "2" for the role dev-b are in progress | a subagent of type "other:qa" | null | null     |

    Examples: No step in progress
      | plan                                    | runner                  | role | roleFrom |
      | a plan whose steps are all not started | a subagent of type "qa" | qa   | host     |
      | a plan whose steps are all not started | the main session        | null | null     |

  @scenario:S4
  Scenario Outline: A run attaches to the only step in progress when it is another role's, marked only-step
    Given a plan whose step "1" is in progress for the role dev-a
    When <runner> runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    Then verified-facts.jsonl holds one line on step "1", attachment only-step, role <role>, roleFrom <roleFrom>, with 3 passed of 3 and 0 failed suites
    And the whole verified-facts.jsonl passes the contract check

    Examples:
      | runner                             | role | roleFrom |
      | a subagent of type "qa"            | qa   | host     |
      | a subagent of type "other:qa"      | null | null     |
      | the main session                   | null | null     |

  @scenario:S5
  Scenario Outline: A report that was not written during the run leaves no fact
    Given a plan whose step "1" is in progress for the role qa
    And a vitest report of 3 of 3 tests passed, "<state>"
    When a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, after 631 ms
    Then verified-facts.jsonl holds no line

    Examples:
      | case                                                                         | state                                            |
      | a report written before the run                                              | written before the run                           |
      | a report whose mtime was moved into the run but which was changed before it | mtime moved into the run, changed before the run |

  @scenario:S6
  Scenario Outline: A run that is not exactly the vitest form, or that did not end, leaves no fact
    Given a plan whose step "1" is in progress for the role qa
    When a subagent of type "qa" runs "<command>" and it ends <outcome>, 3 of 3 tests passed
    Then verified-facts.jsonl holds no line

    Examples:
      | case                         | command                                                                                                | outcome     |
      | an echo into the report path | echo {} > reports/vitest/vitest.json                                                                   | passing     |
      | the npm test script          | npm test                                                                                               | passing     |
      | a command that only mentions the npm test script | echo npm test                                                                                   | passing     |
      | a chained command            | npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json && echo done                    | passing     |
      | an interrupted run           | npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json                                 | interrupted |
      | a configuration file         | npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json --config x                      | passing     |
      | a leading NODE_OPTIONS       | NODE_OPTIONS=--require=./x.cjs npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json | passing     |

    Examples: the plain form, the one the tool configuration captures
      | case                                                | command                                                                                  | outcome |
      | a plain run redirecting into the report             | npx vitest run > reports/vitest/vitest.json                                              | passing |
      | a plain run chained with a conjunction              | npx vitest run && echo done                                                              | passing |
      | a plain run after another command                   | echo done; npx vitest run                                                                | passing |
      | a plain run piped into another command              | npx vitest run \| tee x                                                                  | passing |
      | a plain run backgrounded                            | npx vitest run &                                                                         | passing |
      | a plain run followed by a newline and a command     | npx vitest run\necho done                                                                | passing |
      | a plain run with a configuration file               | npx vitest run --config vitest.config.ts                                                 | passing |
      | a plain run with a short configuration file         | npx vitest run -c vitest.config.ts                                                       | passing |
      | a plain run with another root                       | npx vitest run --root=/tmp                                                               | passing |
      | a plain run with another dir                        | npx vitest run --dir=/tmp                                                                | passing |
      | a plain run with a second output file               | npx vitest run --outputFile=reports/vitest/vitest.json --outputFile=reports/vitest/other.json | passing |
      | a plain run with an output file split from its flag | npx vitest run --outputFile reports/vitest/vitest.json                                   | passing |
      | a plain run with another format                     | npx vitest run --format=json                                                             | passing |
      | a plain run with a json format into a path          | npx vitest run --format=json:/tmp/x.json                                                 | passing |
      | a plain run with another reporter                   | npx vitest run --reporter=verbose                                                        | passing |

    Examples: cucumber-js, the plain form the tool configuration captures
      | case                                            | command                                                                                  | outcome |
      | an echo into the cucumber report path           | echo {} > reports/cucumber/cucumber.json                                                 | passing |
      | a plain run redirecting into the report         | npx cucumber-js > reports/cucumber/cucumber.json                                         | passing |
      | a plain run chained with a conjunction          | npx cucumber-js && echo done                                                             | passing |
      | a plain run chained with a disjunction          | npx cucumber-js \|\| echo done                                                           | passing |
      | a plain run after another command               | echo done; npx cucumber-js                                                               | passing |
      | a plain run piped into another command          | npx cucumber-js \| tee x                                                                 | passing |
      | a plain run backgrounded                         | npx cucumber-js &                                                                        | passing |
      | a plain run appended to the report              | npx cucumber-js >> reports/cucumber/cucumber.json                                        | passing |
      | a plain run followed by a newline and a command | npx cucumber-js\necho done                                                               | passing |
      | a plain run with a configuration file           | npx cucumber-js --config x.js                                                            | passing |
      | a plain run with a short profile                | npx cucumber-js -p ci                                                                    | passing |
      | a plain run with a profile                      | npx cucumber-js --profile ci                                                             | passing |
      | a plain run with another root                   | npx cucumber-js --root /tmp                                                              | passing |
      | a plain run with another dir                    | npx cucumber-js --dir /tmp                                                               | passing |
      | a plain run with another format                 | npx cucumber-js --format progress                                                        | passing |
      | a plain run with another format path            | npx cucumber-js --format json:/tmp/cucumber.json                                         | passing |
      | a plain run with another formatter              | npx cucumber-js --format summary                                                         | passing |
      | a plain run with the format twice               | npx cucumber-js --format json:reports/cucumber/cucumber.json --format json:reports/cucumber/cucumber.json | passing |
      | a plain run with a quoted format                | npx cucumber-js --format 'json:reports/cucumber/cucumber.json'                            | passing |
      | a plain run with a substitution                 | npx cucumber-js $(echo features)                                                         | passing |
      | a plain run with a variable                     | npx cucumber-js $FEATURES                                                                | passing |
      | a plain run with an import                      | npx cucumber-js --import x.ts                                                            | passing |
      | a plain run with a dry run                      | npx cucumber-js --dry-run                                                                | passing |
      | a plain run with a leading role assignment      | AGENT_FLOW_ROLE=qa npx cucumber-js                                                       | passing |
      | a plain run with a leading NODE_OPTIONS         | NODE_OPTIONS=--require=x npx cucumber-js                                                 | passing |

  @scenario:S7
  Scenario: A red report carrying failure messages leaves a line of counts and failure fingerprints, no failure text, and leaves decisions.jsonl untouched
    Given a plan whose step "1" is in progress for the role qa
    And a decisions.jsonl holding one valid line
    When a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends failing, 2 of 3 tests passed, the report carrying failure messages
    Then verified-facts.jsonl holds one line on step "1", attachment role, role qa, roleFrom host, with 2 passed of 3 and 1 failed suites
    And that line carries none of the failure text, the report source or the run output
    And decisions.jsonl is byte-identical to what it was
    And the contract check accepts the worktree

  @scenario:S8
  Scenario: A verified-facts.jsonl that is a link leaves no line and its target unchanged
    Given a plan whose step "1" is in progress for the role qa
    And a verified-facts.jsonl that is a link to a file outside the worktree
    When a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    Then the file outside the worktree is byte-identical to what it was

  @scenario:S9
  Scenario: The contract check accepts the sixth file and still refuses other names
    Given a worktree whose .agent-flow holds a valid verified-facts.jsonl and a stray verified-facts.json
    When the contract check runs on the worktree
    Then it reports one error, for verified-facts.json not being a contract file, and exits with status 1

  @scenario:S10
  Scenario Outline: A fact line carrying failure text is refused
    Given a worktree whose .agent-flow holds a verified-facts.jsonl whose second line carries "<key>" with a failure text
    When the contract check runs on the worktree
    Then it reports one error naming verified-facts.jsonl, line 2 and the key "<key>" as not allowed, and exits with status 1
    And the failure text appears in neither its output nor its error output

    Examples:
      | key             |
      | failureMessages |
      | error_message   |

  @scenario:S11
  Scenario Outline: An over-bound report yields no fact
    Given a plan whose step "1" is in progress for the role qa
    When a subagent of type "qa" runs "<command>" and it ends passing, its <tool> report <size> characters long
    Then verified-facts.jsonl holds no line

    Examples:
      | case                                                                   | command                                                      | tool        | size    |
      | a cucumber-js report one character past the bound                      | npx cucumber-js --format json:reports/cucumber/cucumber.json | cucumber-js | 1048577 |
      | a Stryker report the size of a whole-repo run, 279.7% of the bound     | npx stryker run --mutate core/src/snapshot/snapshot.ts       | stryker     | 2932594 |

  @scenario:S12
  Scenario Outline: A role the agent states is recorded and marked agent-supplied, unless the host gave one
    Given a plan whose step "1" is in progress for the role dev-a
    When <runner> runs "AGENT_FLOW_ROLE=dev-a npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    Then verified-facts.jsonl holds one line on step "1", attachment <attachment>, role <role>, roleFrom <roleFrom>, with 3 passed of 3 and 0 failed suites
    And the whole verified-facts.jsonl passes the contract check

    Examples:
      | runner                        | attachment | role  | roleFrom |
      | the main session              | role       | dev-a | agent    |
      | a subagent of type "other:qa" | role       | dev-a | agent    |
      | a subagent of type "qa"       | only-step  | qa    | host     |

  @scenario:S13
  Scenario Outline: A stated role that is not a role id gives no role
    Given a plan whose step "1" is in progress for the role dev-a
    When the main session runs "AGENT_FLOW_ROLE=<stated> npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    Then verified-facts.jsonl holds one line on step "1", attachment only-step, role null, roleFrom null, with 3 passed of 3 and 0 failed suites

    Examples:
      | stated   |
      | reviewer |
      | DEV-A    |
      | dev-c    |

  @scenario:S14
  Scenario: An append that would pass the size ceiling is refused whole
    Given a plan whose step "1" is in progress for the role qa
    And a verified-facts.jsonl of valid lines, too full for one more line
    When a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends passing, 3 of 3 tests passed
    Then verified-facts.jsonl is byte-identical to what it was

  @scenario:S15
  Scenario Outline: A run in a worktree with no valid plan, or with no .agent-flow, leaves nothing and prints nothing
    Given a worktree in the state "<state>"
    And a fresh vitest report of 3 of 3 tests passed
    When the fact hook runs through its registered command on a <outcome> vitest run
    Then nothing is created under .agent-flow
    And the hook exits with status 0 and prints nothing on stdout or stderr

    Examples:
      | state                             | outcome |
      | with no plan.json                 | passing |
      | with no plan.json                 | failing |
      | with a contract-invalid plan.json | passing |
      | with a contract-invalid plan.json | failing |
      | with no .agent-flow               | passing |
      | with no .agent-flow               | failing |

  @scenario:S16
  Scenario: A cucumber-shaped report at the vitest path leaves no fact
    Given a plan whose step "1" is in progress for the role qa
    When a subagent of type "qa" runs "npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json" and it ends failing, with a cucumber-shaped report
    Then verified-facts.jsonl holds no line

  @scenario:S17
  Scenario Outline: A vitest run that another vitest run of the worktree overlaps leaves no fact
    Given a plan whose step "1" is in progress for the role qa
    When two vitest runs of the worktree go through the hook in the order "<order>"
    Then verified-facts.jsonl holds the lines of the runs "<written>", in that order

    Examples:
      | case                                                       | order                          | written |
      | the second run started and has no end at the first's end   | start 1, start 2, end 1        | none    |
      | the second run started and ended inside the first's window | start 1, start 2, end 2, end 1 | none    |
      | the second run started after the first ended               | start 1, end 1, start 2, end 2 | 1, 2    |

  @scenario:S18
  Scenario: A vitest run whose start was never registered leaves no fact
    Given a plan whose step "1" is in progress for the role qa
    When a vitest run of the worktree ends through the hook with no start registered
    Then verified-facts.jsonl holds no line

  @scenario:S19
  Scenario: Each line the hook writes is also kept, byte for byte, in the host record
    Given a plan whose step "1" is in progress for the role qa
    When two vitest runs of the worktree go through the hook in the order "start 1, end 1, start 2, end 2"
    Then the host record holds the same two lines as verified-facts.jsonl, in the same order

  @scenario:S20
  Scenario: The npm scripts write the reports at the fixed paths, with no flag from the agent
    Given npm test has run at the repository root
    Then reports/vitest/vitest.json exists at the fixed path and holds the vitest report capture reads
    When npm run bdd runs at the repository root on the tag "@feature:fact-capture and @scenario:S1"
    Then reports/cucumber/cucumber.json exists at the fixed path and holds the cucumber report capture reads
    And the reports folder stays git-ignored

  @scenario:S21
  Scenario: The plan-steps rule's example test command is one capture accepts
    Given a plan whose step "1" is in progress for the role dev-a
    When the main session runs the example test command from rules/plan-steps.md and it ends passing, 3 of 3 tests passed
    Then verified-facts.jsonl holds one line on step "1", attachment role, role dev-a, roleFrom agent, with 3 passed of 3 and 0 failed suites
    And the whole verified-facts.jsonl passes the contract check
