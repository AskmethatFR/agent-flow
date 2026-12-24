# context: Panel display
# origin: #347, #358, #361, #363
@feature:panel-verdict
Feature: Read the verdict and the step status in words

  @scenario:S1
  Scenario: The verdict says where the plan stands
    Given a plan of 7 steps whose 4th, "Implementation", is in progress for 38 min
    When the operator opens the Agent Flow panel
    Then the verdict reads "Step 4 of 7, Implementation for 38 min;"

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
    Then the verdict ends with "nothing is waiting for you."

  @scenario:S4
  Scenario Outline: Each step shows its status in words
    Given a step that is <situation>
    When the operator opens the Agent Flow panel
    Then the step shows "<status>" and never "todo" or "in_progress"
    Examples:
      | situation                      | status                                |
      | not started                    | Upcoming                              |
      | in progress                    | In progress                           |
      | done with no verified fact     | Done                                  |
      | done with a verified fact      | Done · verified                       |
      | proposed by an agent           | Proposed · waiting for your approval  |

  @scenario:S5
  Scenario: A proposed step is not counted in the verdict
    Given a plan of 6 planned steps and 1 proposed step, the 4th planned step in progress
    When the operator opens the Agent Flow panel
    Then the verdict starts with "Step 4 of 6"

  @scenario:S6
  Scenario: With no step in progress the verdict has no step position
    Given a plan whose steps are all done or not started
    When the operator opens the Agent Flow panel
    Then the verdict shows no "Step N of M" part and still says what waits on the operator

  @scenario:S7
  Scenario: A workspace with no plan shows no verdict
    Given a workspace with no readable plan
    When the operator opens the Agent Flow panel
    Then no verdict sentence shows

  @scenario:S8
  Scenario: A waiting time that cannot be read is left out
    Given 2 pending requests whose raised time cannot be read
    When the operator opens the Agent Flow panel
    Then the verdict ends with "2 decisions are waiting for you." with no "oldest" part
