# context: Phase 5 drift detection, git output that cannot be read fails one way and only one way
# origin: epic #6, design section 6 "git output"
@feature:unreadable-git
Feature: Unreadable git gives one error and keeps the rest
  The daemon runs git with fixed arguments and shows neither git's exit status nor git's own message: a missing git, a non-zero exit, no answer within ten seconds and more than 1 MiB of output all read as the same one error on the snapshot, taken from a fixed text. Every other part of the snapshot is kept, so a pending request stays in the To decide queue.

  @scenario:S1
  Scenario Outline: Unreadable git gives one error and keeps the rest
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And a pending request "r-1" in requests.jsonl
    And git <failure>
    When the panel polls the snapshot
    Then the snapshot carries exactly one git-changes error
    And the To decide queue still lists the pending request "r-1"
    And the error text does not echo any path from git's output

    Examples:
      | failure                     |
      | is missing from the PATH    |
      | exits with status 128       |
      | does not answer within 10 s |
      | prints more than 1 MiB      |
