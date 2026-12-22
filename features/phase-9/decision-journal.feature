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

  @scenario:S4
  Scenario Outline: A journal entry shows its time in the host's local time
    Given a step with an entry logged at "<logged>"
    And the host is <offset> minutes from UTC at that instant
    When I select the step
    Then the entry shows the time "<shown>"

    Examples:
      | logged               | offset | shown |
      | 2026-11-07T14:01:44Z |      0 | 14:01 |
      | 2026-11-07T14:01:44Z |    120 | 16:01 |
      | 2026-11-07T14:01:44Z |   -300 | 09:01 |
      | 2026-11-07T14:01:44Z |    330 | 19:31 |
      | 2026-11-07T23:30:00Z |    600 | 09:30 |

  @scenario:S5
  Scenario: An entry whose time cannot be read is still listed
    Given a step with an entry whose logged time is not a readable instant
    When I select the step
    Then the entry is listed with its title
    And the entry shows no time

  @scenario:S6
  Scenario: Without a host offset an entry shows no time rather than a wrong one
    Given a step with an entry logged at "2026-11-07T14:01:44Z"
    And the host gives no offset from UTC
    When I select the step
    Then the entry is listed with its title
    And the entry shows no time

  @scenario:S7
  Scenario: A journal entry shows the model that logged it
    Given a step with an entry logged with model "sonnet"
    When I select the step
    Then the entry shows the model "sonnet"

  @scenario:S8
  Scenario: An entry without a model shows no model
    Given a step with an entry that names no model
    When I select the step
    Then the entry shows no model and no placeholder in its place

  @scenario:S9
  Scenario: A step without decisions says "No decisions yet."
    Given a step with no decision
    When I select the step
    Then the step detail shows "No decisions yet."
