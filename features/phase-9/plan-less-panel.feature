# context: Panel display
# origin: #346, #357
@feature:plan-less-panel
Feature: A plan-less panel shows only what helps

  @scenario:S1
  Scenario Outline: A plan-less workspace with nothing to show collapses to one line
    Given the snapshot has no issue, no steps, no request and no error, and the layout is <layout>
    When the operator opens the Agent Flow panel
    Then the panel shows "No steps yet." and no "To decide" heading and no "Nothing to decide."
    Examples:
      | layout  |
      | wide    |
      | compact |

  @scenario:S2
  Scenario: A waiting request is shown on a plan-less workspace
    Given the snapshot has no issue and no steps, and one blocking request "Which table?"
    When the operator opens the Agent Flow panel
    Then the panel shows "To decide" with "Request: Which table?" and its Send button
    And no steps row shows

  @scenario:S3
  Scenario: A rejected plan still shows its error on a plan-less workspace
    Given the snapshot has no issue and no steps, and the error "plan.json · malformed"
    When the operator opens the Agent Flow panel
    Then the panel shows "Snapshot errors" and "plan.json · malformed"

  @scenario:S5
  Scenario: Observed steps still show on a plan-less workspace
    Given the snapshot has no issue, 2 observed steps and no request
    When the operator opens the Agent Flow panel
    Then the 2 steps show with their role and title
    And no "Nothing to decide." shows

  @scenario:S4
  Scenario: Unreadable requests are never hidden on a plan-less workspace
    Given the snapshot has no issue, no steps and no request, and the requests are flagged unreadable
    When the operator opens the Agent Flow panel
    Then the panel shows "Requests cannot be read"

  @scenario:S6
  Scenario: A workspace with a plan keeps its empty To decide card
    Given the snapshot has issue "#42" with steps and an empty queue
    When the operator opens the Agent Flow panel
    Then the panel shows "To decide" and "Nothing to decide."
