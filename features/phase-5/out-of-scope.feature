# context: Phase 5 drift detection, a changed file outside the recorded scope is listed to decide
# origin: epic #6
@feature:out-of-scope @wip
Feature: A file changed outside the scope is listed to decide
  The daemon runs git with fixed arguments from the recorded base and hands the output to core, which matches each path against the recorded scope and the approved exact paths. An item is Issue-level (no step) and is never written to requests.jsonl. The recorded scope applies, not the worktree copy of scope.json.

  @scenario:S1
  Scenario: A tracked file changed outside scope is listed
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the file "daemon/src/main.ts" is tracked and modified since the base
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "daemon/src/main.ts" with origin "Detected" and no step, shown as "Issue-level"
    And the item offers the options "Approve" and "Reject"

  @scenario:S2
  Scenario: A file changed inside scope is not listed
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the file "core/src/drift/loop.ts" is tracked and modified since the base
    And the file "package-lock.json" is unchanged
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item

  @scenario:S3
  Scenario: A new untracked file outside scope is listed
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the file "notes/scratch.md" is new, untracked and not ignored
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "notes/scratch.md"

  @scenario:S4
  Scenario: A file under a gitignored folder is not listed
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And "dist/" is gitignored and the file "dist/bundle.js" exists under it
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item

  @scenario:S5
  Scenario: An approved path is not listed again
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the file "daemon/src/main.ts" is modified since the base and listed as an out_of_scope item
    When I send the answer "Approve" to that item
    And the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item for "daemon/src/main.ts"
    And a later change to "daemon/src/other.ts" is still listed

  @scenario:S6
  Scenario: A rejected path leaves the queue
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the file "daemon/src/main.ts" is modified since the base and listed as an out_of_scope item
    When I send the answer "Reject" to that item
    And the panel polls the snapshot
    Then the To decide queue no longer lists that item
    And the recorded scope is unchanged

  @scenario:S7
  Scenario: An answer to an agent's own out_of_scope request widens nothing
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the agent raised a request "dev-a-3" of type "out_of_scope" about "daemon/src/main.ts"
    And the file "daemon/src/main.ts" is modified since the base
    When I send the answer "Approve" to "dev-a-3"
    And the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "daemon/src/main.ts"

  @scenario:S8
  Scenario: A scope.json edited outside its writer is listed once and the recorded scope still applies
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And .agent-flow/scope.json was edited by hand to add the entry "daemon/**"
    And the file "daemon/src/main.ts" is modified since the base
    When the panel polls the snapshot
    Then the To decide queue lists one tamper item for scope.json
    And the To decide queue lists one out_of_scope item for "daemon/src/main.ts"

  @scenario:S9
  Scenario: An entry added by a later run stays out until approved
    Given a first writer run recorded the scope entry "core/src/drift/**"
    And a later writer run recorded the entries "core/src/drift/**" and "daemon/**"
    And the file "daemon/src/main.ts" is modified since the base
    When the panel polls the snapshot
    Then the To decide queue lists one widening item for the entry "daemon/**"
    And the To decide queue lists one out_of_scope item for "daemon/src/main.ts"
    When I send the answer "Approve" to the widening item
    And the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item for "daemon/src/main.ts"

  @scenario:S10
  Scenario: A narrowing run needs no approval
    Given a first writer run recorded the entries "core/src/drift/**" and "daemon/**"
    And a later writer run recorded the entry "core/src/drift/**" only
    When the panel polls the snapshot
    Then the To decide queue lists no widening item
    And the scope in force is "core/src/drift/**"

  @scenario:S11
  Scenario Outline: Unreadable git gives one error and keeps the rest
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And a pending request "r-1" in requests.jsonl
    And git <failure>
    When the panel polls the snapshot
    Then the snapshot carries exactly one git-changes error
    And the To decide queue still lists "r-1"
    And the error text does not echo any path from git's output

    Examples:
      | failure                     |
      | is missing from the PATH    |
      | exits with status 128       |
      | does not answer within 10 s |
      | prints more than 1 MiB      |

  @scenario:S12
  Scenario: A branch that lost its base commit gives one item, not one per file
    Given a recorded scope with the entry "core/src/drift/**" and the base "a1b2c3d"
    And the base "a1b2c3d" is no longer an ancestor of HEAD after a rebase
    And 30 tracked files outside scope are modified
    When the panel polls the snapshot
    Then the To decide queue lists one item asking for a writer re-run
    And the To decide queue lists no out_of_scope item
