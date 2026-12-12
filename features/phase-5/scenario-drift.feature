# context: Phase 5 drift detection, a changed existing Gherkin scenario is listed to decide
# origin: epic #6
# Fixture files named below are created by each scenario's Given in a temporary git repository; they are not files of this repository.
@feature:scenario-drift
Feature: A changed existing scenario is listed to decide
  The daemon diffs the .feature files from the merge-base of HEAD and the recorded target ref (the remote-tracking ref of the PR's base branch, for example origin/main; the recorded base must still be an ancestor of HEAD) and hands the bounded output to core, which compares scenarios by their id. A changed step, a deleted scenario or a scenario newly tagged @wip is an out_of_spec item. A new scenario, or a change that keeps the meaning, is no drift.

  @scenario:S1
  Scenario: A changed step in an existing scenario is listed
    Given a recorded base where "features/phase-9/sample.feature" has the scenario "S4" with the step "Then the list is empty"
    And the step is now "Then the list shows 1 item"
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_spec item for "features/phase-9/sample.feature" scenario "S4"
    And the item offers the options "Approve" and "Reject"

  @scenario:S2
  Scenario Outline: A change that keeps the meaning is not listed
    Given a recorded base where "features/phase-9/sample.feature" has the scenario "S4"
    And the working tree <change>
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_spec item

    Examples:
      | change                                                          |
      | adds the new scenario "S9" and leaves "S4" as it was            |
      | re-indents the steps of "S4" and adds trailing spaces           |
      | adds a comment line above "S4"                                  |
      | moves "S4" unchanged to "features/phase-9/sample-moved.feature" |
      | removes the @wip tag from "S4"                                  |

  @scenario:S3
  Scenario: A deleted scenario is listed
    Given a recorded base where "features/phase-9/sample.feature" has the scenarios "S4" and "S5"
    And the scenario "S5" is deleted from the file
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_spec item for scenario "S5" saying it was deleted

  @scenario:S4
  Scenario: A scenario newly tagged @wip is listed
    Given a recorded base where "features/phase-9/sample.feature" has the scenario "S4" with no @wip tag
    And the scenario "S4" is now tagged "@wip"
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_spec item for scenario "S4" saying it was disabled

  @scenario:S5
  Scenario: Main merged in with the base still an ancestor gives no item
    Given a recorded target ref "origin/main" and a recorded base where "features/phase-9/sample.feature" has the scenario "S4"
    And "origin/main" gained commits that changed the step of "S4" and added the scenario "S6" after the recorded base
    And "origin/main" was merged into the agent's branch while the local branch "main" did not move
    And the recorded base is still an ancestor of HEAD
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_spec item

  @scenario:S6
  Scenario: A change to relative indentation inside a docstring is listed
    Given a recorded base where "features/phase-9/sample.feature" has the scenario "S4" with a docstring whose lines are "key:" and "  child: 1"
    And the docstring of "S4" now holds "key:" and "child: 1"
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_spec item for scenario "S4"

  @scenario:S7
  Scenario: An @wip line inside a docstring sets no flag
    Given a recorded base where "features/phase-9/sample.feature" has the scenarios "S4" and "S5", and the docstring of "S4" does not hold "@wip"
    And a line of the docstring of "S4" is now "@wip"
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_spec item for scenario "S5"

  @scenario:S8
  Scenario: A keyword line inside a docstring ends no scenario
    Given a recorded base where "features/phase-9/sample.feature" has the scenario "S4" with a docstring holding "a step line"
    And a line of the docstring of "S4" is now "Scenario: not a scenario"
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_spec item for scenario "S4"

  @scenario:S9
  Scenario: A step line beginning with a keyword name stays a step
    Given a recorded base where "features/phase-9/sample.feature" has the scenario "S4" with the step "Then the Feature: toggle is on"
    And the step is now "Then the Feature: toggle is off"
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_spec item for scenario "S4"

  @scenario:S10
  Scenario: A move onto two copies with differing @wip tags is not order dependent
    Given a recorded base where "features/phase-9/a.feature" has the scenario "S4"
    And "features/phase-9/b.feature" gains "S4" tagged "@wip" and "features/phase-9/c.feature" gains "S4" untagged
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_spec item
