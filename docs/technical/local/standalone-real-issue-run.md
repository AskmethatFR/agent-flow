---
id: "standalone-real-issue-run"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-20"
relations:
  depends-on: ["standalone-active-issue-discovery", "snapshot-contract", "host-adapter-boundary"]
  related: ["real-issue-run", "glossary"]
answers:
  - "How is a real issue launched and followed to done outside Paseo proven by the standalone proof command?"
  - "Which evidence and verdict does each proof checkpoint write, and how does QA judge S1-S4?"
decided_in:
  - "#289"
---

# Standalone real-issue run: launch-to-done proof, evidence and verdicts

> **One-liner**: The runbook for the manual Phase 7 exit scenario (`features/phase-7/standalone-real-issue-e2e.feature`, S1-S4): the `standalone-real-issue-proof` command checkpoints the delivered local follow capability on a real issue's `.agent-flow/` run data, writes one evidence directory, and proves that core and the frozen `.agent-flow/` contracts did not change.
> **Links**: [[standalone-active-issue-discovery]] (the local adapter and its safe labels), [[real-issue-run]] (how the target worktree's run data is produced), [[snapshot-contract]] (the five fields the follow reply carries), [[host-adapter-boundary]] (no business rule in the adapter).

## Context

The four scenarios are tagged `@manual`: no BDD driver launches a real agent on a real issue. What the delivered local follow capability returns is fixed by `local/src/issue-follow/`, and the proof reads it rather than re-implementing it: the command admits the target worktree through the local worktree source, calls the delivered follow capability, and records the reply beside the run records it was compared with.

- Agent Flow checkout: the repository at the recorded commit; its `core/` tree is what the baseline covers.
- Target worktree: the issue's git worktree whose `.agent-flow/` files the existing capture path wrote (`real-issue-run.md`).
- Evidence directory: one directory outside the worktree, created by the proof, holding every file below.

## 1. Command and evidence

`node features/support/standalone-real-issue-proof.mjs <mode> <root> <evidenceDir> [now]`

| Mode | `<root>` | Writes in `<evidenceDir>` | Scenario |
|---|---|---|---|
| `baseline` | Agent Flow checkout | `baseline.json`, `verdict.json` | S4 |
| `launch` | target worktree | `plan.json`, `decisions.jsonl`, `reply.json`, `selection.json`, `verdict.json` | S1 |
| `refresh` | target worktree | the same files, keeping `selection.json` (the launch selection) | S3 |
| `done` | target worktree | the same files, `verdict.json` with `mode: "done"` | S2 |

Each mode prints its verdict as one JSON line on stdout: `{ "ok": boolean, "field": string | null, "reason": string | null }`. The exit code is `0` when `ok` is true, `1` when a verdict failed, `2` on a wrong command line (usage on stderr).

**What each evidence file fixes**

| File | Content |
|---|---|
| `plan.json`, `decisions.jsonl` | the run records the reply was checked against, byte for byte at capture time |
| `reply.json` | the delivered local follow reply for the admitted worktree |
| `selection.json` | the issue the launch reply selected: its title and ordered step ids; a later checkpoint reuses it |
| `baseline.json` | every file under `core/` with its path and SHA-256, sorted by path |
| `verdict.json` | `{ mode, at, verdict }` for the last checkpoint in the directory |

A capture refuses and writes nothing when a run record moves or cannot be read while the reply is taken: `plan.json` or `decisions.jsonl` with reason `changed-during-capture` (or its read failure).

## 2. Procedure

1. Before launch, record the baseline into the evidence directory: `baseline <agent-flow-checkout> <evidenceDir>`. The verdict is `ok` only when `core/` holds at least one file (`{ ok: false, field: "core", reason: "missing" }` otherwise).
2. Run the real issue in its worktree with the existing capture path (`real-issue-run.md`); the target worktree's `.agent-flow/` files are written by that path only.
3. With the issue unfinished, capture the launch checkpoint: `launch <worktree> <evidenceDir>`. The reply must show the issue title, ordered steps, current step and time spent (S1); the proof writes the selection it followed.
4. Capture the refresh checkpoint when the run data changes: `refresh <worktree> <evidenceDir>`. The reply must match the run records beside it on `title`, `steps`, `currentStep`, `timeSpent` and `decisions` (S3); a mismatch names the first field that differs.
5. When the run data records the last step as done, capture the done checkpoint: `done <worktree> <evidenceDir>`. No reselection happens: the proof reuses `selection.json` and calls the same local follow capability again. The verdict is `ok` only when the reply is the selected issue and shows every step `done` with `currentStepId` null, a final `timeSpent` for every step, and every logged decision (S2).
6. After the run, capture the core baseline again into a second, empty directory: `baseline <agent-flow-checkout> <evidenceDir-after>`. Compare the two `baseline.json` files: identical bytes mean no file under `core/` (and so no frozen `.agent-flow/` schema in `core/schemas/`) changed, was added or was removed (S4). The same comparison is `baselineVerdictOf` in `local/src/issue-follow/proof.ts`: a changed, added or removed file fails naming its path and reason; changes outside `core/` (`local/`, `features/`, `docs/`) leave the baseline equal.

## 3. Verdict rules

| Checkpoint | Fails when | `field` |
|---|---|---|
| `launch` | title, ordered step shapes, current step or per-step time spent differ from the run records | `title`, `steps`, `currentStep`, `timeSpent` |
| `refresh` | any launch field differs, or a logged decision differs, or the decisions record is missing | `title`, `steps`, `currentStep`, `timeSpent`, `decisions` |
| `done` | the reply is not the selected issue (title or step ids differ from `selection.json`), a step is not `done` or `currentStepId` is not null, a done step has no time spent, or a logged decision is missing or differs | `selection`, `steps`, `timeSpent`, `decisions` |
| `done` | no selection was recorded before (`selection.json` absent) | `selection.json` |
| `baseline` | `core/` holds no file | `core` |

A reply that is refused (the worktree is not admitted) fails with `field: "reply"`, `reason: "refused"`.

## 4. QA procedure

1. Run steps 1-6 of section 2 on one real issue and keep both evidence directories.
2. For S1: `launch` verdict `ok`, and `reply.json` shows title, ordered steps, current step and time spent.
3. For S3: `refresh` verdict `ok`; the five fields match `plan.json` and `decisions.jsonl` stored beside it.
4. For S2: `done` verdict `ok`, `selection.json` unchanged from launch, and `reply.json` shows every step `done`, the final time spent per step and every logged decision.
5. For S4: the two `baseline.json` files are byte-identical, and the frozen contracts (`core/schemas/*.schema.json`) are part of that baseline.
6. `verifyCheckpoint` re-runs a stored verdict against the stored evidence: any hand edit of the evidence makes the re-verification fail with `field: "verdict.json"`, `reason: "mismatch"`.
