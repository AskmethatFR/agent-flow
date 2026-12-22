# context: Phase 9 panel step detail, decision journal kind tags and roles
# origin: #375
@feature:decision-journal
Feature: Decision journal
  A selected step's journal entries show what kind each entry is and which role logged it.

  @scenario:S1
  Scenario Outline: A journal entry carries a tag for its kind
    Given a step with an entry of kind "<kind>"
    When I select the step
    Then the entry shows the tag "<label>"

    Examples:
      | kind       | label     |
      | decision   | Decision  |
      | step_event | Step      |
      | question   | Question  |
      | deviation  | Deviation |

  @scenario:S2
  Scenario: The four kind tags look different from one another
    Given a step with one entry of each kind
    When I select the step
    Then no two of the four tags share the same styling

  @scenario:S3
  Scenario: A journal entry shows the role that logged it
    Given a step with an entry logged by role "dev-a"
    When I select the step
    Then the entry shows the role "dev-a" next to its kind tag
