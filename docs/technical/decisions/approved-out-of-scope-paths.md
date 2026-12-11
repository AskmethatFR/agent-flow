---
id: "approved-out-of-scope-paths"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-11"
relations:
  depends-on: ["drift-items", "drift-approval"]
  related: ["drift-digest", "scope-runs"]
answers:
  - "What does an Approve on an out_of_scope item do, and where does the approved path come from?"
  - "Why does an approval never widen the recorded scope, unlock the lockfile exemption, or clear another item kind?"
  - "How does an answer to an out_of_scope item pass the answer RPC's listed-id check?"
decided_in:
  - "#228"
---

# Approved out-of-scope paths: an Approve drops one listed path, never widens

> **One-liner**: a path git listed is approved when the daemon's answer record holds a line whose id is exactly `drift:out_of_scope:<digestOf(path)>` and whose answer is exactly `Approve`; `approvedPathsOf` filters those paths before the scope matches, so an approval drops one listed path and widens nothing.
> **Links**: [[drift-items]] (the out-of-scope items), [[drift-approval]] (the answer record, the listed-id check), [[drift-digest]] (the id suffix), [[scope-runs]] (the recorded scope). Scenarios: `features/phase-5/out-of-scope.feature` S5, S6, S7, S13.

## Context

S11 (#225) lists each changed path outside the recorded scope as an issue-level `out_of_scope` item with options Approve and Reject ([[drift-items]]), but an answer to one was refused until S13: the answer RPC's listed-id check knew the plan-step items only ([[drift-approval]]). S13 (#228) makes an answer count. The bounds are the design's and the scenarios': the recorded scope belongs to the issue's writer runs ([[scope-runs]]), S6 rules a rejected path leaves the queue with the recorded scope unchanged, and S7 rules an agent's own out_of_scope answer widens nothing. An approval must drop exactly one listed path and change nothing else.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Approved path | `approvedPathsOf(answerRecord, paths)` (`core/src/drift/out-of-scope.ts`): a path is approved when the record holds a line with id exactly `drift:out_of_scope:<digestOf(path)>` and answer exactly `Approve`, case-exact; the approved set is the listed paths whose digest an approval names | the id is a one-way digest ([[drift-digest]]): the path is never read back from the id, and an Approve line whose 32-hex id no listed path digests to filters nothing |
| Where the filter runs | `outOfScopeChangesOf` takes the record as an optional 4th parameter and filters the approved paths before `outOfScopeOf` matches them against the recorded scope; `driftOf`'s signature is unchanged | an approved path leaves the candidate list before the scope matches: it never widens the recorded scope and never feeds the lockfile exemption (R-B), so an approved `package.json` does not unlock a listed `package-lock.json` |
| The record | the daemon's answer record ([[drift-approval]]), already read from the worktree's host state folder (0700, outside the worktree) as `SnapshotFiles.answerRecord`: no new field, no wire change; the line shape `{id, at, answer}` stays frozen | one record, one reader; the daemon already passes it to `driftOf` |
| An unreadable record | a record that is not text, or whose lines fail the responses contract, approves nothing, as `driftOf` does | the record never approves from a line it cannot read |
| Another item kind | an Approve line whose id names `added_step` or any other kind filters no out_of_scope path | the approval drops a path of one kind; it clears no `added_step` item |
| Reject | a Reject line leaves the item answered through the queue's existing answered-id path and filters nothing: the recorded scope is byte for byte untouched | S6: a rejection decides the item, it never edits the scope |
| The listed-id check | `isListedDriftId` holds any id matching `^drift:out_of_scope:[0-9a-f]{32}$` by shape alone: `driftOf` computed it from a path git listed, so the answer never re-reads git; every other refusal stands ([[drift-approval]]) | listing stays the snapshot's job; the RPC answers from the record and the next poll re-lists |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Write the approved path into `scope.json` | the scope belongs to the issue's writer runs ([[scope-runs]]): an approval is not a widening |
| Approve a glob, or widen the recorded entry | S6 holds the recorded scope unchanged and S7 holds an agent's own out_of_scope answer to widening nothing; a widening waits for a writer run's approval (S9) |
| Build the path from the id | the id is a sha256/128 digest ([[drift-digest]]): one-way, so the path can only come from the paths git listed |
| Trust `responses.jsonl` | agent-writable: an agent could approve its own drift ([[drift-approval]]) |
| Re-read git at answer time | cost, and listing is the snapshot's job ([[drift-items]]): the RPC answers from the record and the next poll re-lists |

## Known limits

- **An out_of_scope answer is accepted by shape, not by re-listing.** The answer RPC holds the id by shape alone ([[drift-approval]], the Answerable items row): it does not re-run git to check the path is still listed, so a well-formed id that names no listed item can still be answered, and the record then holds an Approve line that filters nothing until a path with that digest is listed again. Whether that shape check should be tightened to a re-listing is the open question the S13 review left at [[drift-approval]]; this record notes the accepted limit, it does not settle it.
- **An approval cannot be undone from the panel.** The record holds the Approve line and the answered-id path drops the item on every poll: a later change to the same path is listed nowhere until the record fills ([[drift-approval]], Record full). An un-approve is not an offered answer.