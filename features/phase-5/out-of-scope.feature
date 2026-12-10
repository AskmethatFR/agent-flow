# context: Phase 5 drift detection, a changed file outside the recorded scope is listed to decide
# origin: epic #6
@feature:out-of-scope
Feature: A file changed outside the scope is listed to decide
  The daemon runs git with fixed arguments from the merge-base of HEAD and the recorded target ref (the remote-tracking ref of the PR's base branch, for example origin/main), computed at each poll and taken only while the recorded base is still an ancestor of HEAD. Core matches each path against the recorded scope and the approved exact paths. An item is Issue-level (no step); an item that cannot change anything (scope tamper, lost base) offers one option, "Acknowledge". No item is ever written to requests.jsonl. The recorded scope applies, not the worktree copy of scope.json.

  @scenario:S1
  Scenario: A tracked file changed outside scope is listed
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the file "daemon/src/main.ts" is tracked and modified since the recorded base
    When the panel polls the snapshot
    Then the daemon diffs from the merge-base of HEAD and the recorded target ref
    And the To decide queue lists one out_of_scope item for "daemon/src/main.ts" with origin "Detected" and no step, shown as "Issue-level"
    And the item offers the options "Approve" and "Reject"

  @scenario:S2
  Scenario: Files changed inside scope are not listed
    Given a recorded scope with the entries "core/src/drift/**" and "features/phase-5/*.feature" and the recorded base "a1b2c3d"
    And the files "core/src/drift/loop.ts" and "core/src/drift/loop.test.ts" are tracked and modified since the recorded base
    And the file "features/phase-5/loop-detection.feature" is new, untracked and not ignored
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item

  @scenario:S3 @wip
  Scenario: A new untracked file outside scope is listed
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the file "notes/scratch.md" is new, untracked and not ignored
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "notes/scratch.md"

  @scenario:S4 @wip
  Scenario: A file under a gitignored folder is not listed
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And "dist/" is gitignored and the file "dist/bundle.js" exists under it
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item

  @scenario:S5 @wip
  Scenario: An approved path is not listed again
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the file "daemon/src/main.ts" is modified since the recorded base and listed as an out_of_scope item
    And the item was answered "Approve" from the panel
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item for "daemon/src/main.ts"

  @scenario:S6 @wip
  Scenario: A rejected path leaves the queue
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the file "daemon/src/main.ts" is modified since the recorded base and listed as an out_of_scope item
    And the item was answered "Reject" from the panel
    When the panel polls the snapshot
    Then the To decide queue no longer lists that item
    And the recorded scope is unchanged

  @scenario:S7 @wip
  Scenario: An answer to an agent's own out_of_scope request widens nothing
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the agent raised a request "dev-a-3" of type "out_of_scope" about "daemon/src/main.ts"
    And the file "daemon/src/main.ts" is modified since the recorded base
    And the request "dev-a-3" was answered "Approve" from the panel
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "daemon/src/main.ts"

  @scenario:S8 @wip
  Scenario: A scope.json edited outside its writer is listed once and the recorded scope still applies
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And .agent-flow/scope.json was edited by hand to add the entry "daemon/**"
    And the file "daemon/src/main.ts" is modified since the recorded base
    When the panel polls the snapshot
    Then the To decide queue lists one tamper item for scope.json offering the single option "Acknowledge"
    And the To decide queue lists one out_of_scope item for "daemon/src/main.ts"

  @scenario:S9 @wip
  Scenario: An entry added by a later run stays out until approved
    Given a first writer run recorded the scope entry "core/src/drift/**"
    And a later writer run recorded the entries "core/src/drift/**" and "daemon/**"
    And the file "daemon/src/main.ts" is modified since the recorded base
    When the panel polls the snapshot
    Then the To decide queue lists one widening item for the entry "daemon/**"
    And the To decide queue lists one out_of_scope item for "daemon/src/main.ts"

  @scenario:S10 @wip
  Scenario: A narrowing run needs no approval
    Given a first writer run recorded the entries "core/src/drift/**" and "daemon/**"
    And a later writer run recorded the entry "core/src/drift/**" only
    When the panel polls the snapshot
    Then the To decide queue lists no widening item
    And the scope in force is "core/src/drift/**"

  @scenario:S11 @wip
  Scenario Outline: Unreadable git gives one error and keeps the rest
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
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

  @scenario:S12 @wip
  Scenario: A branch that lost its base commit gives one item, not one per file
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the recorded base "a1b2c3d" is no longer an ancestor of HEAD after a history rewrite
    And 30 tracked files outside scope are modified
    When the panel polls the snapshot
    Then the To decide queue lists one item asking for a writer re-run, offering the single option "Acknowledge"
    And the To decide queue lists no out_of_scope item

  @scenario:S13 @wip
  Scenario: An approval of one path leaves another path listed
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the files "daemon/src/main.ts" and "daemon/src/other.ts" are modified since the recorded base
    And "daemon/src/main.ts" was approved from its out_of_scope item
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "daemon/src/other.ts"
    And the To decide queue lists no out_of_scope item for "daemon/src/main.ts"

  @scenario:S14
  Scenario: Main merged in with the base still an ancestor gives no item
    Given a recorded scope with the entry "core/src/drift/**", the target ref "origin/main" and the recorded base "a1b2c3d"
    And "origin/main" gained 12 commits changing "daemon/src/main.ts" and "package.json" after the recorded base
    And "origin/main" was merged into the agent's branch while the local branch "main" did not move
    And the recorded base "a1b2c3d" is still an ancestor of HEAD
    And the file "core/src/drift/loop.ts" is modified since the merge
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item

  @scenario:S15
  Scenario Outline: A lockfile changed with a workspace manifest in scope is not listed
    Given a recorded scope with the entries "core/src/drift/**" and <scope_entry> and the recorded base "a1b2c3d"
    And the file <manifest> is tracked and modified since the recorded base
    And the file "package-lock.json" is tracked and modified since the recorded base
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item

    # A manifest is any workspace package.json changed in scope (package.json:9-15 lists the workspaces).
    # The second row is a dependency added through core/package.json, which also changes the root package-lock.json.
    Examples:
      | scope_entry         | manifest            |
      | "package.json"      | "package.json"      |
      | "core/package.json" | "core/package.json" |

  @scenario:S16
  Scenario: A lockfile changed with its manifest out of scope is listed
    Given a recorded scope with the entry "core/src/drift/**" and the recorded base "a1b2c3d"
    And the file "package-lock.json" is tracked and modified since the recorded base
    When the panel polls the snapshot
    Then the To decide queue lists one out_of_scope item for "package-lock.json"

  @scenario:S17 @wip
  Scenario: An approved widening brings its entry into scope
    Given a first writer run recorded the scope entry "core/src/drift/**"
    And a later writer run recorded the entries "core/src/drift/**" and "daemon/**"
    And the file "daemon/src/main.ts" is modified since the recorded base
    And the widening item for the entry "daemon/**" was approved
    When the panel polls the snapshot
    Then the To decide queue lists no out_of_scope item for "daemon/src/main.ts"
