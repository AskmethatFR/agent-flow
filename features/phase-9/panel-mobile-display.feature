# context: Panel display
# origin: #300, #334
@feature:panel-mobile-display
Feature: Read the plan on a phone

  @scenario:S1
  Scenario Outline: Steps list vertically with no horizontal scroll
    Given a plan with 7 steps and a screen <width> px wide
    When the operator opens the Agent Flow panel and opens the full plan
    Then the 7 steps appear one under the other in plan order
    And the panel has no horizontal scroll
    Examples:
      | width |
      | 360   |
      | 430   |

  @scenario:S2
  Scenario: A tapped step opens its detail under it
    Given a step with one decision and a step after it
    When the operator taps the step
    Then its decision shows directly under that step
    And the next step is below the detail

  @scenario:S3
  Scenario Outline: The same snapshot reads the same on a phone and on desktop
    Given one snapshot with a Blocking request, a Detected item and a current step
    And the layout is <layout>
    When the operator opens the Agent Flow panel
    Then the copy, the order, the Blocking, Detected and Current markers and the 2 s poll are the desktop ones
    Examples:
      | layout  |
      | compact |
      | wide    |

  @scenario:S4
  Scenario Outline: Active issues are one full-width row each, with the scope label
    Given <discovery>
    When the operator opens the Agent Flow panel
    Then the strip shows <rows> and <label>
    Examples:
      | discovery                        | rows        | label                        |
      | denied enumeration, one readable | one row     | "Current workspace only"     |
      | 20 issues and 1 omitted          | twenty rows | "Active issues not shown: 1" |

  @scenario:S5
  Scenario Outline: Each state shows its fixed copy
    Given the poll is <state>
    When the operator opens the Agent Flow panel
    Then the panel shows "<copy>"
    Examples:
      | state       | copy                                          |
      | loading     | Loading the plan…                             |
      | refused     | Agent Flow cannot read this workspace.        |
      | unreachable | The Agent Flow server did not answer. Retrying. |

  @scenario:S6
  Scenario: Polling continues after a failed poll
    Given the last poll failed and the panel shows the unreachable notice
    When the next poll succeeds
    Then the panel shows the plan again

  @scenario:S7
  Scenario Outline: Tappable rows are at least 44 px tall
    Given a plan with a step and a running agent to choose
    When the operator opens the Agent Flow panel and opens the full plan
    Then the <row> has a hit area of at least 44 px
    Examples:
      | row             |
      | step row        |
      | agent choice    |
      | clear selection |

  @scenario:S8
  Scenario: Hostile text is stripped, bounded and wrapped
    Given an issue title, a step title and an error text with control characters and over 200 code points
    When the operator opens the Agent Flow panel
    Then the control characters are gone and each text is cut to 200 code points
    And the texts wrap inside the screen width

  @scenario:S9
  Scenario: Requests show in the snapshot order with the omitted count
    Given a queue of 3 rows in snapshot order, the oldest last in the file, and 1 request omitted
    When the operator opens the Agent Flow panel
    Then the To decide rows are in the snapshot order, with no re-sorting
    And "Requests not shown: 1" ends the section

  @scenario:S10
  Scenario: Steps and section titles are announced by role and state
    Given a plan with two steps, one open
    When the operator opens the Agent Flow panel and opens the full plan
    Then each step row is a button, expanded for the open one and collapsed for the other
    And "To decide" and "Snapshot errors" are headers

  @scenario:S11
  Scenario: Answer controls are at least 44 px tall
    Given a compact snapshot with oldest request "old" before "new", 1 omitted request and a two-option request
    When the operator opens the Agent Flow panel
    Then each option, the answer field and Send have a hit area of at least 44 px
