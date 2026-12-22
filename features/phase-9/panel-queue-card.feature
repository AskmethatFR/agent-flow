# context: Panel display
# origin: #366
@feature:panel-queue-card
Feature: Identify a request on its To decide card

  @scenario:S2
  Scenario Outline: Each request type has its own kind label
    Given a pending <type> request from role "Dev A" on the plan step titled "Spec"
    When the operator opens the Agent Flow panel
    Then the card shows "<label> · Dev A · Spec"
    Examples:
      | type         | label        |
      | question     | Question     |
      | out_of_spec  | Out of spec  |
      | out_of_scope | Out of scope |
      | added_step   | Added step   |

  @scenario:S3
  Scenario: An issue-level request shows no step name
    Given a pending out_of_spec request from role "Dev A" attached to no step
    When the operator opens the Agent Flow panel
    Then the card shows "Out of spec · Dev A · Issue-level"

  @scenario:S4
  Scenario: A request on a step missing from the plan keeps its step id
    Given a pending question request from role "Dev B" on a step that is not in the plan, with id "x9"
    When the operator opens the Agent Flow panel
    Then the card shows "Question · Dev B · x9"
