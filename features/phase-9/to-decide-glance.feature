# context: Panel display
# origin: #348, #360
@feature:to-decide-glance
Feature: See at a glance what waits for a decision

  @scenario:S1
  Scenario: The badge shows how many decisions wait
    Given a queue of 3 pending requests
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "3 pending" in the amber style

  @scenario:S2
  Scenario: The badge counts the requests not shown
    Given 51 pending requests, 50 listed and 1 omitted
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "51 pending"
    And "Requests not shown: 1" still ends the section

  @scenario:S3
  Scenario: Nothing to decide gives a calm badge
    Given no pending request
    When the operator opens the Agent Flow panel
    Then the To decide badge shows "0 pending" in the muted style

  @scenario:S4
  Scenario: An answered request leaves the badge on the next poll
    Given 2 pending requests "r-1" and "r-2" and the panel open
    When an answer to "r-1" is written and the panel polls
    Then the To decide badge shows "1 pending"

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
    Then the To decide badge shows "1 pending"
    And no step shows a pill

  @scenario:S8
  Scenario: An answered request leaves the step pill on the next poll
    Given step "s4" has 2 pending requests and the panel open
    When an answer to one of them is written and the panel polls
    Then step "s4" shows the pill "1 to decide"

  @scenario:S9
  Scenario Outline: A request that waited 30 minutes or more shows its wait in amber
    Given a pending request waiting <minutes> minutes
    When the operator opens the Agent Flow panel
    Then its waiting time shows "<minutes> min" in the <style> style
    Examples:
      | minutes | style |
      | 29      | plain |
      | 30      | amber |
      | 68      | amber |

  @scenario:S10
  Scenario: A request with no readable raise time shows no wait and no amber
    Given a pending request whose raise time cannot be read
    When the operator opens the Agent Flow panel
    Then the request shows no waiting time
    And nothing on it is amber because of a wait

  @scenario:S11
  Scenario: The wait colour follows the snapshot, not the panel clock
    Given a snapshot whose request is marked as a long wait and carries the label "5 min"
    When the operator opens the Agent Flow panel
    Then its waiting time "5 min" shows in the amber style
