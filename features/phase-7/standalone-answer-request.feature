# context: Standalone host
# origin: #288
@feature:standalone-answer-request
Feature: Answer a pending request standalone
  @scenario:S1
  Scenario: Authenticated answer is saved with confirmation
    Given an authenticated operator, a pending request and two existing response lines
    When the operator answers the request
    Then one valid line is appended, earlier lines stay unchanged, and "Answer saved. The agent was not woken." is shown

  @scenario:S2
  Scenario: Saved answer is available on the next poll
    Given the standalone host saved an answer for a blocked agent
    When the agent next polls responses.jsonl
    Then the saved answer is read and the request leaves the pending queue

  @scenario:S3
  Scenario: Invalid answer is refused without a write
    Given an authenticated operator, a pending request and a multiline answer
    When the operator sends that answer
    Then "invalid-answer" is returned and no file changes

  @scenario:S4
  Scenario: Unauthenticated answer is refused without a write
    Given a pending request
    When an unauthenticated caller answers it
    Then the answer is refused as unauthenticated and no file changes
