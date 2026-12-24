# context: Phase 9 panel display on a phone, summary first view
# origin: #356, #396
@feature:panel-mobile-summary
Feature: Review status and decisions first on a phone

  @scenario:S1
  Scenario: Compact opening summarizes proven status and attention
    Given compact issue "#142" "Magic link" has 7 planned steps, step 4 "Implementation" at 38 min, 3 of 5 scenarios green, 1 contradicted claim, 1 proposed step and 4 pending requests, oldest waiting 68 min
    When the operator opens the Agent Flow panel
    Then the summary shows the issue and title, 7 step-status segments, "Step 4 of 7", "Implementation", "38 min", "3 of 5 scenarios green (verified)", "1 claim contradicted", "1 proposed step" and "4 decisions are waiting for you, the oldest for 68 min."
    And the full plan and step details stay hidden

  @scenario:S4
  Scenario: Operator opens the full plan from the summary
    Given a compact summary with 2 plan steps
    When the operator chooses "Open plan and decisions"
    Then the full plan shows both steps in plan order with their existing decision-detail buttons
