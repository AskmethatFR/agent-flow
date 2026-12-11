---
id: "drift-approval"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-11"
relations:
  depends-on: ["drift-detection", "drift-items", "answer-delivery", "verified-facts"]
  related: ["answer-request", "queue-core", "drift-digest"]
answers:
  - "When does an answer clear a drift item?"
  - "Where is the answer record kept, and what is its format?"
  - "In which order does the answer RPC write a drift answer, and what happens when a write fails?"
decided_in:
  - "#219"
  - "#228"
---

# Drift approval: an answer counts only when the daemon recorded it

> **One-liner**: the answer RPC appends a drift answer (`drift:` id) to `responses.jsonl`, then to the daemon's answer record `answers.jsonl` in the worktree's host state folder, outside the worktree; `driftOf` lists no item whose id that record holds. A line of `responses.jsonl` neither clears a drift item nor blocks its answer.
> **Links**: [[drift-detection]] (section 1 rule 2, section 2, section 4 row S3, section 6 `responses.jsonl` row), [[drift-items]] (the items, the `Answers` row), [[answer-delivery]] (the confined append), [[verified-facts]] (S17, the host state folder). Scenarios: `features/phase-5/drift-approval.feature` S1-S4.

## Context

Drift items are computed on every poll and never written ([[drift-items]]). An agent can write `responses.jsonl`, so a line there must not settle a drift item: it would approve its own drift. Section 1 rule 2 of [[drift-detection]] keeps the proof of an answer outside the worktree. The format of host state is not frozen, so this record names it.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Where | `<real home>/.local/state/agent-flow/worktrees/<sha256 of the worktree realpath>/answers.jsonl`: the folder the capture hook keeps `verified-facts.jsonl` in, derived the same way (`hostStateFolderOf`, `daemon/src/snapshot/read-agent-flow-file.ts`); a folder that lies inside the real worktree is refused as unreadable, by both readers and the writer, as `standard-steps.json` is ([[drift-items]]) | one host state folder per worktree; no agent tool writes there, and a home inside the worktree would put the record within the agent's reach |
| Format | one line per answer, byte for byte the line appended to `responses.jsonl`: `{"id","at","answer"}`, the frozen `response:1` shape; read with `responsesContract`, so a line that fails it answers nothing | one line builder, one reader; the record never holds a text the worktree does not |
| Who writes | the answer RPC only, for a `drift:` id only; a request answer writes no record | requests keep the [[answer-delivery]] rules unchanged |
| Already answered | for a `drift:` id the RPC checks the record, not `responses.jsonl`: a hand-written line does not refuse the panel's answer (S3); a record that holds the id refuses `already-answered`; nothing awaits from that read to the record's append | the record is the only proof; the check and both appends stay in one synchronous run, as in [[answer-delivery]] |
| Answerable items | for a `drift:` id the RPC refuses `invalid-answer` before any write and before the workspace lookup an answer over 1024 characters (`MAX_DRIFT_ANSWER_LENGTH`), and, after the record check, an id no item of the worktree lists now: `isListedDriftId` reads `plan.json` and the operator's `standard-steps.json` (the RPC gets `env: process.env`, as `getSnapshot`), is handed the scope tamper candidates the daemon computes from `scope-runs.jsonl` and the worktree `scope.json` (S14, #229) and the widening candidates (S9, #230), computed with the answer record the RPC just read, and computes `driftOf` as the snapshot does; a plan that cannot be read lists none. An out_of_scope id (`^drift:out_of_scope:[0-9a-f]{32}$`, S13, #228) is well-formed by shape alone: `driftOf` computed it from a path git listed, so the answer never re-reads git, and the acceptance is by shape, not by re-listing ([[approved-out-of-scope-paths]]) | the #219 security review: a record line stays small; no new refusal reason, so the wire contract stays as it is. Since S13 (#228) the record is no longer bounded by the plan: an out_of_scope id is held by shape, so a crafted RPC call can name an item no reviewer saw, and can fill the record towards `MAX_TEXT_LENGTH` (accepted under Q1: the caller is the operator's own panel, the record sits in host state 0700) ([[approved-out-of-scope-paths]]) |
| Write order | `responses.jsonl` first, then the record, decided here | the agent reads its answer from the worktree; an item stays listed until the record holds it, so a failure between the two writes never clears an item the agent cannot see |
| Folder | created before any write, one folder of the chain at a time from below the real home, mode 0700, each then checked with `lstat` to be a real directory, not a link, as `capture/shared/src/shared/host-state.ts` does; the append (`appendResponse`) refuses a folder that is not at its own real path, a record that is a link, a FIFO or hard-linked, and a record past `MAX_TEXT_LENGTH` | no folder is ever made through a link; the confinement rules of the worktree append, reused |
| Failure | refused `cannot-write` before any write, nothing written: no home, a relative home or one that does not resolve, a state folder inside the worktree, a folder of the chain that cannot be made or is a link, a record that cannot be read, and a record that cannot take the line, a separator and a line feed (its bytes plus the line's plus 2 past `MAX_TEXT_LENGTH`). Only an I/O error on the record's own append is left once `responses.jsonl` has the line: `cannot-write`, the worktree line stays, the item stays listed and can be answered again | fail closed: an item is never cleared without the record; that rare retry may leave a second line in `responses.jsonl`, which readers already accept |
| Clearing | `driftOf(steps, standardTitles, answerRecord)` drops each item whose id the record holds, before the cap of 50; a record that is unreadable or too large clears nothing and gives one `answer-record` error; a missing record is no error | core decides, the daemon only reads ([[workspace-layout-core-boundary]]) |
| Wiring | `getSnapshot` reads the record with `readAnswerRecord` and passes it as `SnapshotFiles.answerRecord`; the plugin's answer RPC gets `home: homedir()` | as the capture record ([[verified-facts]] S17) |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Let `responses.jsonl` clear a drift item | agent-writable: an agent could approve its own drift |
| Write the record first | an item could clear while the agent never sees the answer |
| A record of ids only | the answer itself would be lost; S1 and S3 name the recorded answer |
| Refuse an answer that is not one of the item's options | not asked by the scenarios; request answers are free text too |

## Consequences / Constraints

- **MUST**: only the daemon's answer RPC writes `answers.jsonl`; no hook or capture command.
- **MUST NOT**: let any line of `responses.jsonl` clear a drift item or refuse its answer.
- **Threat model**: agents run as the same OS user (Q1), so an agent can still write the record by hand; the record keeps an honest agent's stray line from settling drift, it does not stop a hostile one.
- **Record full**: once the record passes `MAX_TEXT_LENGTH`, every drift answer of that worktree is refused `cannot-write`, and the reader refuses the record as too large, so the items it had answered are listed again. The cap of 1024 characters keeps one record line to about 6 KiB at worst once JSON-escaped (it was about 192 KiB under the 64 KiB request cap), so the record takes at least about 160 answers before it fills.
- **Panel text**: a drift answer refused `invalid-answer` (over 1024 characters, or an item no longer listed) shows the fixed `invalid-answer` message of [[answer-request]], which names the 65536-character bound of a request answer.
- The plugin and the tests: a test passes its own `home`; none writes under the real home.
