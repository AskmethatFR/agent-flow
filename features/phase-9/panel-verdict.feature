# context: Panel display
# origin: #347, #358
@feature:panel-verdict
Feature: Read the verdict and the step status in words

  @scenario:S1
  Scenario: The verdict says where the plan stands
    Given a plan of 7 steps whose 4th, "Implementation", is in progress for 38 min
    When the operator opens the Agent Flow panel
    Then the verdict reads "Step 4 of 7, Implementation for 38 min."

  @scenario:S2
  Scenario Outline: The verdict says what waits on the operator
    Given <count> pending requests, the oldest waiting <wait> min
    When the operator opens the Agent Flow panel
    Then the verdict ends with "<sentence>"
    Examples:
      | count | wait | sentence                                                |
      | 1     | 12   | 1 decision is waiting for you, the oldest for 12 min.   |
      | 4     | 68   | 4 decisions are waiting for you, the oldest for 68 min. |

  @scenario:S3
  Scenario: The verdict says nothing waits
    Given a plan with no pending request
    When the operator opens the Agent Flow panel
    Then the verdict ends with "Nothing is waiting for you."
