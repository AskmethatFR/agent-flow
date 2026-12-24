# context: Phase 9 panel display on a phone, summary first view
# origin: #356, #396, #397
@feature:panel-mobile-summary
Feature: Review status and decisions first on a phone

  @scenario:S1
  Scenario: Compact opening summarizes proven status and attention
    Given compact issue "#142" "Magic link" has 7 planned steps, step 4 "Implementation" at 38 min, 3 of 5 scenarios green, 1 contradicted claim, 1 proposed step and 4 pending requests, oldest waiting 68 min
    When the operator opens the Agent Flow panel
    Then the summary shows the issue and title, 7 step-status segments, "Step 4 of 7", "Implementation", "38 min", "3 of 5 scenarios green (verified)", "1 claim contradicted", "1 proposed step" and "4 decisions are waiting for you, the oldest for 68 min."
    And the full plan and step details stay hidden

  @scenario:S2
  Scenario: Unavailable evidence leaves no placeholder in the summary
    Given a compact readable plan with no current step, scenario fact, contradicted claim, proposed step or pending request
    When the operator opens the Agent Flow panel
    Then the summary shows no step position or unavailable evidence count and says "Nothing is waiting for you."

  @scenario:S3
  Scenario: Summary queue preserves order, overflow and two-step answering
    Given a compact snapshot with oldest request "old" before "new", 1 omitted request and a two-option request
    When the operator opens the Agent Flow panel
    Then To decide keeps "old" before "new", ends with "Requests not shown: 1" and keeps option selection followed by Send

  @scenario:S4
  Scenario: Operator opens the full plan from the summary
    Given a compact summary with 2 plan steps
    When the operator chooses "Open plan and decisions"
    Then the full plan shows both steps in plan order with their existing decision-detail buttons

  @scenario:S5
  Scenario: A typed answer survives a visit to the full plan
    Given a compact snapshot with oldest request "old" before "new", 1 omitted request and a two-option request
    When the operator opens the Agent Flow panel
    And I have typed "Use SQLite" in the answer of "r-1"
    And the operator presses "Open plan and decisions" and then "Back to summary"
    Then the answer field of "r-1" still shows "Use SQLite"
