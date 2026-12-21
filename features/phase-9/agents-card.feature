# context: Panel display
# origin: #355, #371, #373
@feature:agents-card
Feature: Agents card

  @scenario:S1
  Scenario: One row per role in plan order
    Given a plan whose steps carry the roles dev-a, dev-b, qa and security in that order
    When the operator opens the Agent Flow panel
    Then the Agents card lists the rows "Dev A", "Dev B", "QA", "Security" in that order

  @scenario:S2
  Scenario: The current step's agent shows Running
    Given the current step belongs to dev-a and the host reports its agent running
    When the operator opens the Agent Flow panel
    Then the "Dev A" row shows "Running" and no other row does

  @scenario:S3
  Scenario Outline: A role without a live step shows its progress
    Given a role whose steps are <steps>, the step before its first step being titled "Implement"
    When the operator opens the Agent Flow panel
    Then its row shows "<text>"
    Examples:
      | steps          | text                                |
      | all todo       | Not started · starts after Implement |
      | all done       | Done                                |
      | done and todo  | Waiting                             |

  @scenario:S4
  Scenario Outline: The host state of the current agent shows as reported
    Given the current step belongs to dev-a and the host state is <host>
    When the operator opens the Agent Flow panel
    Then the "Dev A" row shows "<text>"
    Examples:
      | host    | text    |
      | stopped | Stopped |
      | unknown | Unknown |

  @scenario:S5
  Scenario: A row shows the latest model declared for its role
    Given dev-a declared the models "sonnet" then "opus" in its decisions
    When the operator opens the Agent Flow panel
    Then the "Dev A" row shows the model "opus"

  @scenario:S6
  Scenario: A role with no declared model shows none
    Given no decision of qa declares a model
    When the operator opens the Agent Flow panel
    Then the "QA" row shows no model text

  @scenario:S7
  Scenario Outline: A running agent shows its loop state
    Given the current step of dev-a is <loop> and the host reports it running
    When the operator opens the Agent Flow panel
    Then the "Dev A" row shows "<text>"
    Examples:
      | loop                                         | text    |
      | failing the same test 3 runs in a row        | Looping |
      | not failing the same test 3 runs in a row    | No loop |

  @scenario:S8
  Scenario: An unanswered blocking question pauses its role
    Given dev-b has a blocking request that no answer has settled
    When the operator opens the Agent Flow panel
    Then the "Dev B" row shows "Paused on your question"

  @scenario:S9
  Scenario Outline: A request that is answered or not blocking does not pause its role
    Given dev-b has a request that is <kind> and dev-b is the current agent, running
    When the operator opens the Agent Flow panel
    Then the "Dev B" row shows "Running"
    Examples:
      | kind                   |
      | blocking and answered  |
      | not blocking           |

  @scenario:S10
  Scenario: No plan, no Agents card
    Given a workspace with no readable plan
    When the operator opens the Agent Flow panel
    Then the panel shows no Agents card
