# context: Panel display
# origin: #355, #371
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

  @scenario:S10
  Scenario: No plan, no Agents card
    Given a workspace with no readable plan
    When the operator opens the Agent Flow panel
    Then the panel shows no Agents card
