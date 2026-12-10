# context: Phase 4 exit, a human answer resumes a real agent, run by hand
# origin: #180
@feature:answer-round-trip @manual
Feature: Real round trip: the agent resumes
  A human answer from the panel resumes a stopped real agent with no terminal, and the evidence names the path and the seconds, or says that none resumed it.

  @scenario:S1
  Scenario: A real agent's blocking question stops it and waits in the queue
    Given a real agent on the Paseo desktop works a step in progress for its role
    When the agent raises a blocking request and ends its turn
    Then the To decide queue shows the request with its waiting time
    And the agent is stopped

  @scenario:S2
  Scenario: A human answer from the panel resumes the agent without a terminal
    Given a blocking request from a stopped real agent is in the To decide queue
    And I have opened no terminal since the agent started
    When I answer "Use option B" from the panel
    Then the agent resumes and its next output acts on "Use option B"

  @scenario:S3
  Scenario: The evidence names the resuming path and the time to resume
    Given the agent resumed after my answer
    When the evidence of the run is recorded
    Then it names the path that resumed the agent, the SDK wake or the responses.jsonl floor
    And it gives the seconds between the answer and the resume

  @scenario:S4
  Scenario: No path resumes the agent and the kill ruling goes to the user
    Given I answered a request that no wake can reach
    And the agent has not resumed after 120 seconds
    When the evidence of the run is recorded
    Then it says that neither path resumed the agent
    And it puts the kill ruling to the user without deciding it
