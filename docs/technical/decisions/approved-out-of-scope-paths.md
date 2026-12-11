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

# Approved out-of-scope paths: an answer clears one listed item, never widens

> **One-liner**: an out_of_scope item is cleared when the daemon's answer record holds a line whose id is exactly `drift:out_of_scope:<digestOf(path)>`, whatever the answer; `driftOf` already drops every listed id the record holds, so an Approve drops one listed path, a Reject decides it, and neither widens the scope. S13's code change is the listed-id check, which now holds such an id by shape.
> **Links**: [[drift-items]] (the out-of-scope items), [[drift-approval]] (the answer record, the listed-id check), [[drift-digest]] (the id suffix), [[scope-runs]] (the recorded scope). Scenarios: `features/phase-5/out-of-scope.feature` S5, S6, S7, S13.

## Context

S11 (#225) lists each changed path outside the recorded scope as an issue-level `out_of_scope` item with options Approve and Reject ([[drift-items]]), but an answer to one was refused until S13: the answer RPC's listed-id check knew the plan-step items only ([[drift-approval]]). S13 (#228) makes an answer count. The bounds are the design's and the scenarios': the recorded scope belongs to the issue's writer runs ([[scope-runs]]), S6 rules a rejected path leaves the queue with the recorded scope unchanged, and S7 rules an agent's own out_of_scope answer widens nothing. An approval must drop exactly one listed path and change nothing else.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| What clears an item | `listedOf` in `driftOf` (`core/src/drift/drift.ts`) skips any candidate whose id the record holds, whatever the answer: the item leaves the To decide queue on the next poll | one mechanism for both answers; S5 (Approve) and S6 (Reject) differ only in what the human decided, not in what the code does |
| No path is read back | the record names an id, a one-way digest ([[drift-digest]]), and core never turns it into a path: the scope matcher and the lockfile exemption (R-B) see only the paths git listed and the recorded entries, so an approval is not a scope entry, unlocks no lockfile exemption and clears no `added_step` item | an approval decides a path's item; it never adds a scope entry and never edits `scope.json` or the record |
| No filter of its own | S13 adds no filter and no parameter to `outOfScopeChangesOf` or `driftOf`: the S13 review measured a pre-scope filter as redundant, since the S5, S6, S7 and S13 scenarios pass without it | one mechanism, not two with different answers: a case-exact `Approve` match in the filter, any answer in `driftOf`; the filter's own claim to protect the lockfile exemption did not hold, because `driftOf` only feeds the exemption paths git listed, never an approved one |
| The record | the daemon's answer record ([[drift-approval]]), already read from the worktree's host state folder (0700, outside the worktree) as `SnapshotFiles.answerRecord`: no new field, no wire change; the line shape `{id, at, answer}` stays frozen | one record, one reader; the daemon already passes it to `driftOf` |
| An unreadable record | a record that is not text, or whose lines fail the responses contract, approves nothing, as `driftOf` does | the record never approves from a line it cannot read |
| Another item kind | a record line whose id names `added_step` clears that item only, never an out_of_scope one, and the reverse | the id is the key: answering one item reaches exactly that item |
| Reject | a Reject line leaves the item answered through the same answered-id path: the recorded scope is byte for byte untouched | S6: a rejection decides the item, it never edits the scope |
| The listed-id check | `isListedDriftId` holds any id matching `^drift:out_of_scope:[0-9a-f]{32}$` by shape alone: `driftOf` computed it from a path git listed, so the answer never re-reads git; every other refusal stands ([[drift-approval]]) | listing stays the snapshot's job; the RPC answers from the record and the next poll re-lists |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Write the approved path into `scope.json` | the scope belongs to the issue's writer runs ([[scope-runs]]): an approval is not a widening |
| Approve a glob, or widen the recorded entry | S6 holds the recorded scope unchanged and S7 holds an agent's own out_of_scope answer to widening nothing; a widening waits for a writer run's approval (S9) |
| Build the path from the id | the id is a sha256/128 digest ([[drift-digest]]): one-way, so the path can only come from the paths git listed |
| An `approvedPathsOf` pre-scope filter (the first cut of this slice) | redundant beside the answered-id path: the scenarios pass without it. Its one distinct effect was to drop an approved path before the lockfile exemption's input, which `driftOf` never feeds an approved path into anyway |
| Trust `responses.jsonl` | agent-writable: an agent could approve its own drift ([[drift-approval]]) |
| Re-read git at answer time | cost, and listing is the snapshot's job ([[drift-items]]): the RPC answers from the record and the next poll re-lists |

## Known limits

- **An out_of_scope answer is accepted by shape, not by re-listing.** The answer RPC holds the id by shape alone ([[drift-approval]], the Answerable items row): it does not re-run git to check the path is still listed. A well-formed id that names no listed item can be answered, and its record line clears nothing until a path with that digest is listed, because `driftOf` only skips ids of candidates it actually built. Reaching such an id needs a crafted RPC call: the panel offers Approve and Reject on the rows it lists only. Tightening the shape check to a re-listing is left open, and the cost is why it was not taken: the answer RPC would run git on every drift answer.
- **An answer cannot be undone from the panel.** The record holds the line and the answered-id path drops the item on every poll: a later change to the same path is listed nowhere until the record fills ([[drift-approval]], Record full). An un-approve is not an offered answer.
- **The record is no longer bounded by the plan.** S13 lets the RPC accept an out_of_scope id without reading a plan, so a caller can fill the record towards `MAX_TEXT_LENGTH` with arbitrary well-formed ids, after which drift answers are refused `cannot-write`. The caller is the operator's own panel and the record sits in host state 0700, so this stays within Q1 (visible drift, not a hostile-agent defence).