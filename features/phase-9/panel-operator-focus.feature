# context: Panel operator focus
# origin: #401, #403
@feature:panel-operator-focus
Feature: Keep operator attention and answering usable

  @scenario:S1
  Scenario: Compact attention comes before navigation and agents
    Given a compact panel with a summary, a pending request, agent choices, an issue card and an Agents card
    When the operator opens the Agent Flow panel
    Then the summary and To decide render above the agent picker, issue card and Agents card

  @scenario:S2
  Scenario Outline: A failed poll preserves the last snapshot and the operator's place
    Given the last snapshot with a step selected and the plan open
    When one poll fails
    Then <outcome>

    @example:snapshot
    Examples:
      | outcome                                                  |
      | the last snapshot stays on screen with a "Retrying" banner |

    @example:place
    Examples:
      | outcome                                      |
      | the selected step and opened plan are unchanged |

  @scenario:S12
  Scenario: A second tap closes an open compact step
    Given a compact full plan with a step open
    When the operator taps that step again
    Then the step detail closes and the full plan stays open

  @scenario:S13
  Scenario: Back to summary closes the compact full plan
    Given a compact full plan open
    When the operator chooses "Back to summary"
    Then the summary shows and the plan closes

  @scenario:S14
  Scenario: The opened compact plan comes before To decide
    Given a compact summary with a pending request
    When the operator chooses "Open plan and decisions"
    Then the opened plan renders before To decide

  @scenario:S10
  Scenario: Wide attention and title come before the Agents card
    Given a wide panel with a title, a verdict, a pending request and an Agents card
    When the operator opens the Agent Flow panel
    Then the title and verdict render above the Agents card and the Agents card sits under To decide

  @scenario:S15
  Scenario: Seven wide steps keep their minimum width
    Given a wide panel with 7 steps
    When the operator opens the plan
    Then each step is at least 140 px wide and only the steps row scrolls

  @scenario:S16
  Scenario Outline: Steps and buttons show a pressed state
    Given a wide panel with a step and a button
    When the operator presses and holds the <target>
    Then the <target> shows a visible pressed state

    Examples:
      | target |
      | step   |
      | button |

  @scenario:S3
  Scenario Outline: Long request text and decision reasons can be read in full
    Given a <view> longer than 200 characters
    When the operator expands the <view>
    Then the entire text is readable

    @example:request
    Examples:
      | view                 |
      | pending request text |

    @example:reason
    Examples:
      | view                               |
      | decision reason in the step detail |

  @scenario:S11
  Scenario: Step detail names the step and lists contradictions before decisions
    Given step 3 titled "Implement" with contradicted facts and decisions
    When the operator opens the step
    Then the detail is headed "Step 3 · Implement"
    And contradicted facts list before decisions

  @scenario:S4
  Scenario: Sending and answered states are visible on the answer button
    Given a pending request with a valid answer
    When the operator sends the answer
    Then the button reads "Sending…" while the send is pending
    And once answered the button is disabled

  @scenario:S5
  Scenario: A blank answer cannot be sent
    Given a pending request with a blank answer
    When the operator presses Send
    Then no answer is saved for the request
    And the answer field remains editable

  @scenario:S6
  Scenario: A picked option is marked selected
    Given a pending request with two offered options
    When the operator picks one option
    Then that option is marked selected

  @scenario:S7
  Scenario: One tap sends an answer while the phone keyboard is open
    Given a phone with its keyboard open and a valid answer entered
    When the operator taps Send once
    Then one answer is saved and its reply is shown

  @scenario:S8
  Scenario Outline: The contradiction pill counts and pluralises contradicted claims
    Given a step with <count> contradicted claims
    When the operator opens the plan
    Then the step's contradiction pill reads "<label>"

    Examples:
      | count | label                 |
      | 1     | 1 claim contradicted  |
      | 2     | 2 claims contradicted |

  @scenario:S21
  Scenario: Summary segments differ by more than colour and have labels
    Given a compact summary with upcoming, in-progress, done and contradicted step segments
    When the operator opens the Agent Flow panel
    Then the segments differ by shape or pattern as well as colour
    And each segment has an accessibility label naming its step and status

  @scenario:S22
  Scenario: The verdict is one sentence with verified scenarios before waiting
    Given a plan with a current step, verified scenario evidence and pending requests
    When the operator opens the Agent Flow panel
    Then the verdict is one punctuated sentence
    And its scenarios clause includes "(verified)" and comes before its waiting clause, matching the summary wording

  @scenario:S24
  Scenario: The pending count and blocking marker sit beside To decide
    Given 3 pending requests, one of them blocking
    When the operator opens the Agent Flow panel
    Then "3 pending" sits beside "To decide"
    And "Blocking" appears first in a warning colour

  @scenario:S9
  Scenario: A waiting issue card opens its workspace
    Given an active issue card that says "Waiting on you"
    When the operator presses the card
    Then the panel shows that issue's workspace and plan

  @scenario:S17
  Scenario: The agent picker has a heading and every agent action is a button
    Given two running agents
    When the operator selects the first running agent
    Then the agent picker has a heading "Running agents"
    And every agent action has button role

  @scenario:S18
  Scenario: A refused agent choice explains and refreshes
    Given a selected agent and a choice no longer eligible
    When the operator chooses it and selection is refused
    Then "That agent is no longer available" shows
    And the agent list refreshes with the current selection unchanged

  @scenario:S23
  Scenario: Role, status and contradiction labels and colours stay consistent
    Given a running dev-a step in progress beside a step with a contradicted claim
    When the operator reads it on the compact and the wide view
    Then role, status and contradiction read with the same labels on both views
    And each of them keeps one colour across summary, step row, step detail and Agents card

  @scenario:S19
  Scenario: A rejected plan shows its error and corrective guidance first
    Given a workspace whose plan.json is rejected as malformed
    When the operator opens the plan
    Then the plan error renders at the top with what to fix
    And no "No steps yet." shows

  @scenario:S20
  Scenario: An unreadable workspace is reported once
    Given an unreadable workspace
    When the operator opens the plan
    Then "Agent Flow cannot read this workspace." shows exactly once
