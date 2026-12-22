# context: Panel display
# origin: #348, #360
@feature:to-decide-glance
Feature: See at a glance what waits for a decision

  @scenario:S1
  Scenario: The badge shows how many decisions wait
    Given a queue of 3 pending requests
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "3" in the amber style

  @scenario:S2
  Scenario: The badge counts the requests not shown
    Given 51 pending requests, 50 listed and 1 omitted
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "51"
    And "Requests not shown: 1" still ends the section

  @scenario:S3
  Scenario: Nothing to decide gives a calm badge
    Given no pending request
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "0" in the muted style

  @scenario:S4
  Scenario: An answered request leaves the badge on the next poll
    Given 2 pending requests "r-1" and "r-2" and the panel open
    When an answer to "r-1" is written and the panel polls
    Then the To decide badge shows "1"

  @scenario:S5
  Scenario: The badge does not change the queue order
    Given pending requests "r-a" raised at 10:20 and "r-b" raised at 10:05
    When the operator opens the Agent Flow panel
    Then the To decide rows show "r-b" before "r-a"

  @scenario:S6
  Scenario: A step with pending requests shows an "N to decide" pill
    Given step "s4" has 2 pending requests and step "s3" has none
    When the operator opens the Agent Flow panel
    Then step "s4" shows the pill "2 to decide"
    And step "s3" shows no pill

  @scenario:S7
  Scenario: An issue-level request counts in the badge but on no step
    Given one pending request with no step
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "1"
    And no step shows a pill

  @scenario:S8
  Scenario: An answered request leaves the step pill on the next poll
    Given step "s4" has 2 pending requests and the panel open
    When an answer to one of them is written and the panel polls
    Then step "s4" shows the pill "1 to decide"
