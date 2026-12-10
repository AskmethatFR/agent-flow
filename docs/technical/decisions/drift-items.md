---
id: "drift-items"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["drift-detection", "drift-digest", "queue-core"]
  related: ["queue-snapshot", "snapshot-rpc", "request-scope-contracts"]
answers:
  - "Where are drift items computed, and why are they never written to requests.jsonl?"
  - "What is the subject of an added_step item, and how large may a subject be?"
  - "Where do drift items sit in the To decide queue, and how does the cap of 50 apply to them?"
  - "How does the panel tell a detected item from a request?"
  - "Where should the host-owned list of standard step titles come from?"
decided_in:
  - "#216"
  - "#217"
  - "#218"
---

# Drift items: computed in core on every snapshot build, never written

> **One-liner**: `driftOf(plan.steps, standardTitles)` (`core/src/drift/drift.ts`) turns each `proposed` plan step that is neither a rework nor titled as one of the operator's standard steps into an `added_step` item, `origin: 'detected'`, options Approve and Reject, on every `buildSnapshot`; the items follow the pending requests inside the same cap of 50 and are never written anywhere. Every subject handed to `digestOf` is capped at 1024 UTF-8 bytes.
> **Links**: [[drift-detection]] (section 1 rules 1 and 3c, section 4 row S1, sections 5, 6, 8: Q4, R-C), [[drift-digest]] (the id suffix), [[queue-core]] (order, cap), [[queue-snapshot]], [[snapshot-rpc]] (the wire).

## Context

Phase 5 lists drift for a human decision. Q4 ruled that drift is not a new request contract: `request:1` stays frozen and core computes the items ([[drift-detection]] section 1 rule 5). S1 is the first detector: a step the agent proposed after the plan started. `plan.json` already marks each step `planned` or `proposed` (`core/src/contracts/plan.ts`; `addStep` in `core/src/lifecycle/step-lifecycle.ts` sets `proposed` once any step has left `todo`).

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Where | `driftOf` in core, called by `buildSnapshot` on an accepted plan; a rejected plan gives no item | core computes, the daemon and the panel do not ([[workspace-layout-core-boundary]]) |
| Written? | never: not to `requests.jsonl`, not to any file | Q4; an agent can edit `requests.jsonl`, and a write during a read would make polling a writer |
| Detector | `proposedStepsOf` (`core/src/drift/proposed-steps.ts`): every step whose `origin` is `proposed`, in plan order | the plan writer already records who added the step |
| Subject | the step id; id `drift:added_step:<digestOf(step id)>` | unique in `plan.json` (`readPlan` refuses duplicates) and unchanged when the title is edited, so an answer finds its item again |
| Subject cap | `MAX_SUBJECT_BYTES = 1024` UTF-8 bytes, checked in `driftOf` for every detector; a subject past it gives no item and one error `plan.json · steps[<index>] · id · exceeds 1024 bytes, so its drift item cannot be listed`; errors capped by `capErrors` | the #215 security review; refusing, not truncating, so two long subjects never share an id; the error keeps the drift visible |
| Well-formed subject | a subject holding a lone surrogate gives no item and one error `… · id · is not well-formed Unicode, so its drift item cannot be listed` (`/\p{Cs}/u`, the `isWellFormed` test; the tsconfig lib is ES2022) | `TextEncoder` turns every lone surrogate into U+FFFD, so two different subjects would share one id |
| Reserved prefix (Q4) | `queueOf` refuses a `requests.jsonl` record whose id starts with `drift:` (`DRIFT_ID_PREFIX`): listed nowhere, not counted in `omittedRequests`, one error `requests.jsonl · <line> · id · uses the reserved prefix drift:` that never echoes the id; these errors join the file's line errors under one `capErrors` | an agent request with a drift item's id would share its key, and an Approve on the Detected row would answer the agent's own request. `request:1` stays frozen: the reader refuses, the schema does not |
| Item | `{ id, step, role, type: 'added_step', text: step title, options: ['Approve', 'Reject'], blocking: false, waitingTime: null, origin: 'detected' }` | the queue item shape, so the panel and the answer RPC need no second path; not blocking: waking or blocking the agent is out of scope ([[drift-detection]] section 10) |
| Order | after the pending requests, in plan order | an item has no raised-at instant, like an undated request, which [[queue-core]] sorts last |
| Cap | one cap of 50 (`MAX_QUEUED_REQUESTS`) for requests and items together; items past it are added to `omittedRequests` | the wire bound of [[queue-core]] holds whatever the plan size |
| Error order | drift errors first, before the decision errors | they are `plan.json` errors, and a rejected plan's errors come first too |
| Wire | `QueuedRequest.origin: 'request' \| 'detected'`, required; `step` stays non-nullable (Q8 lands in S11) | the core type equals the zod schema (`panel/shared/snapshot-rpc.test.ts`) |
| Panel | the first row of an item reads `Detected: <text>` instead of `Request: <text>`; "Requests cannot be read" shows whenever `requestsUnreadable` is true, above any item still listed | a reviewer sees that no agent raised it, and a listed drift item never hides that the requests file was refused; the panel maps a closed enum to a label, it computes nothing |
| Answers | `responses.jsonl` does not clear a drift item in S1 | the answer record decides (S3, `drift-approval`); a hand-written line must never clear one |

### Standard process step titles (R-C, open point 1)

Implemented in #217 (`proposed-step-drift/S5`), as ruled by the user:

- **One operator config file per host**, `$XDG_CONFIG_HOME/agent-flow/standard-steps.json` (default `~/.config/agent-flow/standard-steps.json`; an unset, empty or relative `XDG_CONFIG_HOME` falls back to it, as the XDG spec says), holding `{ "titles": ["Documentation capture", "Functional documentation capture"] }`.
- **Read by the daemon only** (`readStandardSteps` in `daemon/src/snapshot/read-agent-flow-file.ts`), on every poll, with the confined reader's rules: the config home resolved to its real path, then no link at `agent-flow/` or the file, a regular file, at most `MAX_TEXT_LENGTH` bytes. An `agent-flow/` folder that is, or lies inside, the real worktree being snapshotted is not the operator's: the file counts as unreadable (no titles, one error), whatever `XDG_CONFIG_HOME` or a link points at. The daemon hands the text to core as `SnapshotFiles.standardSteps`, as it does `ci-status`; `buildSnapshot` calls `standardTitlesOf` (`core/src/drift/standard-steps.ts`), which checks its shape, and passes the titles to `driftOf(steps, standardTitles)`. Core matches the exact title.
- **Not agent-writable by design**: outside every worktree, written by no hook or capture command, and not under the per-worktree host state the capture commands write (`~/.local/state/agent-flow/worktrees/<sha>`). Agents run as the same OS user (Q1), so this keeps an honest agent away; it does not stop a hostile one.
- **Missing file**: no titles, no error. **Unreadable, too large, or not `{"titles": [strings]}`**: no titles plus one `standard-steps.json` error. Every proposed step is then listed: a false positive, never a hidden step.

### Rework steps (`proposed-step-drift/S3`)

A step the step lifecycle created by restarting a done step is not listed: its id is `<parent id>.rework-<n>` (`n` from 1 to 9 digits, no leading zero, the lifecycle's `reworkPattern`), its title `<parent title> (rework <n>)` and its role the parent's, the parent being a `done` step of the same plan (`reworkOf` and `startStep` in `core/src/lifecycle/step-lifecycle.ts`). The detector reads the number and the title through the lifecycle's own `reworkNumberOf`, and finds the parent in a map of the plan's steps by id, so a plan of n steps costs O(n). A proposed step that only looks like one is listed. Answering a Detected row wakes no agent: `wakeOf` refuses every `drift:` id.

### Considered and rejected

| Option | Why rejected |
|---|---|
| Append items to `requests.jsonl` | Q4; agent-writable, and polling would write |
| Subject = step title | a title edit would orphan the answer; titles repeat |
| Truncate a long subject | two subjects with the same first 1024 bytes would share an id, so an approval would pass to the other |
| A separate `driftItems` field on the snapshot | two lists for one queue; the panel and the answer form would need a second path |
| Drift items first in the queue | they would push older agent requests past the cap |
| Standard titles in `.agent-flow/` or `plan.json` | agent-writable |

## Consequences / Constraints

- **MUST**: every later detector passes its subject through `driftOf`'s cap; none calls `digestOf` on an uncapped subject.
- **MUST NOT**: write a drift item to any file.
- **MUST**: build every item id with `DRIFT_ID_PREFIX`, the prefix the requests reader refuses.
- **MUST NOT**: let an agent, a hook or a capture command write `standard-steps.json`; only the operator does.
