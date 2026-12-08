---
id: "queue-snapshot"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-08"
relations:
  depends-on: ["queue-core", "snapshot-contract", "host-adapter-boundary"]
  related: ["snapshot-rpc", "request-scope-contracts"]
answers:
  - "How does the queue reach the polled snapshot and the wire?"
  - "Does a rejected plan.json hide the pending requests?"
  - "Where do the queue errors sit among the snapshot errors?"
  - "How does the daemon read requests.jsonl?"
decided_in:
  - "#178"
---

# The queue joins the snapshot as two additive fields computed by buildSnapshot

> **One-liner**: `Snapshot` gains `queue` and `omittedRequests`, filled by `buildSnapshot` from `queueOf` once per build, before the plan check, so a rejected `plan.json` still shows every pending request; the daemon reads `requests.jsonl` through the confined reader at `MAX_TEXT_LENGTH`, and the wire schema mirrors the two fields.
> **Links**: [[queue-core]] (the reader reused unchanged), [[snapshot-contract]] (additive evolution rule), [[host-adapter-boundary]] (bounded host reads), [[snapshot-rpc]] (the wire).

## Context

[[queue-core]] left open how `Queue` joins `Snapshot` and the wire. The panel polls one snapshot per worktree; the "To decide" queue must arrive in that poll, in core order, with the same `now` as the step times, and stay visible when the plan is unusable.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Shape | two top-level fields, `queue: readonly QueuedRequest[]` and `omittedRequests: number`, added after `omittedUnattachedFacts` | additive only ([[snapshot-contract]] evolution rule); the `Queue` errors join the one `errors` list |
| Input | `SnapshotFiles` gains optional `requests` and `responses`, each a file's text or `{ unavailable: <code> }`; an absent one counts as `missing` | an empty queue and no error, the [[queue-core]] rule for a missing file |
| Where computed | `buildSnapshot` calls `queueOf` once, before the plan check, as it reads the CI status and the unattached entries (`core/src/snapshot/snapshot.ts`) | the rejected-plan return keeps the queue |
| Error order | after the file errors (plan or decisions, reports, verified facts, unattached entries), before the host errors (CI status, agent state), in both branches | file errors first, host errors last, as before |
| Daemon read | `requests.jsonl` joins the whitelist of the confined reader with a read limit of `MAX_TEXT_LENGTH` (`daemon/src/snapshot/read-agent-flow-file.ts`); no new reader, no path built from input | the reader's guards (no link, one name, no FIFO, bounded read) cover the new agent-writable file |
| Wire | `SnapshotSchema` (`panel/shared/snapshot-rpc.ts`) mirrors the two fields; a queued request's `waitingTime` has the `timeSpent` shape | the type-equality test holds core and wire equal |

### Considered and rejected

| Option | Why rejected |
|---|---|
| A separate `get-queue` RPC | two polls and two `now` values: the waiting times and the step times could disagree |
| A nested `Queue` object in `Snapshot` | a second error list next to `errors` |
| The queue only on an accepted plan | a broken `plan.json` would hide every pending request |

## Consequences / Constraints

- **Cost**: up to 202 more errors per snapshot ([[queue-core]] error cap), up to 2 MiB more read per poll once both files are read, two more fields in every snapshot fixture.
- **MUST**: the daemon reads the queue files only through the confined reader, at `MAX_TEXT_LENGTH`.
- **MUST**: a surface shows the queue in the order the snapshot gives ([[queue-core]]).
- **Out of scope**: reading `responses.jsonl` in the daemon (#178, next slice), the panel display of the queue.
