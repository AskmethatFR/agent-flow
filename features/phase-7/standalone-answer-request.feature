# context: Standalone host
# origin: #288
@feature:standalone-answer-request
Feature: Answer a pending request standalone
  @scenario:S1
  Scenario: Authenticated answer is saved with confirmation
    Given an authenticated operator, a pending request and two existing response lines
    When the operator answers the request
    Then one valid line is appended, earlier lines stay unchanged, and "Answer saved. The agent was not woken." is shown
