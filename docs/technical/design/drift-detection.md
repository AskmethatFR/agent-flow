---
id: "drift-detection"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["scope-origin", "loop-threshold", "queue-core", "answer-delivery", "verified-facts"]
  related: ["request-scope-contracts", "workspace-layout-core-boundary", "host-adapter-boundary"]
answers:
  - "How is drift detected, shown and approved in Phase 5 (epic #6)?"
  - "Which slices, in which order and lanes, deliver it?"
  - "Which contracts change, which trust boundaries open, which false positives are expected?"
decided_in:
  - "#6"
---

# Drift detection (epic #6, Phase 5)

> **One-liner**: core computes drift items (out of scope, proposed step, changed scenario) on every snapshot build and never writes them to `requests.jsonl`; an approval counts only when the daemon's host record holds it; a loop is 3 identical failures per step and test. The detectors make drift **visible**; they do not resist a hostile agent (Q1).
> **Links**: [[scope-origin]], [[loop-threshold]], [[queue-core]], [[answer-delivery]], [[verified-facts]], [[request-scope-contracts]]. Scenarios: `features/phase-5/*.feature`, all `@wip` until their slice is cut.

## 1. Approach

| # | Rule |
|---|---|
| 1 | Item id `drift:<kind>:<sha256/128 of subject>` (32 hex), from a pure SHA-256 in core (core may not use `node:crypto`, [[workspace-layout-core-boundary]]). SHA-256 is kept because NIST test vectors pin a hand-written implementation byte for byte, it needs no dependency, and the daemon already hashes with `node:crypto` (`read-agent-flow-file.ts:103`), so a test can cross-check the two. The id is a stable key, not a defence: a hostile agent is out of scope (Q1). The digest is its own slice, S0. Options: Approve / Reject; an item that changes nothing (scope tamper, lost base) offers one option, **Acknowledge**. |
| 2 | An answer counts only if the daemon's host record, kept outside the worktree, holds it (closes the gap in [[answer-delivery]]). |
| 3 | The scope writer records each run in host state, outside the worktree: time, invoking role as the host saw it, **recorded base** (the commit at the first run, an ancestry anchor only), **target ref** (the remote-tracking ref of the PR's base branch, for example `origin/main`, never the local `main`), scope text. The first run sets the recorded base; later runs keep it. The detector reads the scope from the record; the worktree `scope.json` is only checked for tampering. |
| 3a | Diff origin (R-A, R-E): while the recorded base is an ancestor of HEAD, git diffs from `merge-base(HEAD, recorded target ref)`, computed at each poll. A rebase or a merge of `origin/main` into the agent's branch (the local `main` does not move) gives no item. When the recorded base is no longer an ancestor: one Acknowledge item saying changes outside the scope are not listed, and no out_of_scope item until a later slice re-anchors the base (S12, [[drift-items]]). |
| 3b | Lockfiles (R-B): a lockfile change (`package-lock.json`) is exempt when a manifest is in scope; otherwise it is listed. A manifest is any workspace `package.json` changed in scope (`package.json:9-15` lists six workspaces): a dependency added through an in-scope `core/package.json` also changes the root `package-lock.json` and stays exempt (`out-of-scope/S15`, second row). |
| 3c | Standard process steps (R-C): steps of the team's standard process (for example "Documentation capture", "Functional documentation capture", `proposed` in `docs/technical/capture/evidence/real-issue-run/claude-code-rerun/plan.json:88-100`) count as planned. They are identified by a **host-owned list of standard step titles** (daemon config, not agent-writable): the operator's `$XDG_CONFIG_HOME/agent-flow/standard-steps.json`, read by the daemon only (ruled in #217, [[drift-items]]). |
| 4 | The daemon runs git with fixed arguments; core parses the output. |
| 5 | PM vs architect: the PM proposed `out_of_scope` as a `request:2` with `paths`; the architect computes items in core and never writes them, which follows Q4, so no `request:2`. |

Rejected: appending to `requests.jsonl` (agents can edit it, and it would write during a read); hashing in the daemon; `@noble/hashes`; a non-cryptographic hash (approval hijack by collision); diffing in the hooks; a glob engine for scope entries.

## 2. Diagram

```mermaid
flowchart LR
  subgraph RT["Agent runtime"]
    SW["agent-flow-scope via gh"]
    FC["fact capture and fingerprints"]
    AG["agents"]
  end
  subgraph WT["Worktree, agent-writable"]
    SJ["scope.json"]
    PJ["plan.json"]
    VF["verified-facts"]
    RQ["requests"]
    RS["responses"]
    SRC["source and feature files"]
  end
  subgraph HS["Host state"]
    SR["scope-runs: at, invoker, recorded base, target ref, scope"]
    VR["facts record"]
    AR["answers record"]
  end
  subgraph D["daemon, I/O only"]
    RD["confined reads"]
    GIT["git: merge-base with target ref, untracked, feature diff"]
    ANS["answer RPC: worktree then record"]
  end
  subgraph C["core, pure"]
    DB["diffBaseOf"]
    OOS["out-of-scope"]
    PS["proposed steps"]
    GS["scenario diff"]
    LP["loop N=3"]
    Q["queue and drift items"]
  end
  subgraph P["panel"]
    QL["To decide: Detected, Issue-level"]
    PR["rail: Proposed, Looping"]
  end
  SW --> SJ
  SW --> SR
  FC --> VF
  FC --> VR
  AG --> PJ
  AG --> RQ
  SJ --> RD
  SR --> RD
  PJ --> RD
  VF --> RD
  VR --> RD
  RQ --> RD
  RS --> RD
  AR --> RD
  RD --> DB --> GIT
  SRC --> GIT
  RD --> OOS
  RD --> PS
  RD --> LP
  RD --> Q
  GIT --> OOS
  GIT --> GS
  OOS --> Q
  PS --> Q
  GS --> Q
  Q --> QL
  LP --> PR
  PS --> PR
  QL -- answer --> ANS
  ANS --> RS
  ANS --> AR
```

Not rendered here: the node ids are plain and every label is quoted, so it should render; check it in the first PR that shows it.

## 3. Modules and files (`core/src/drift/` is new)

| Piece | File | Reuses |
|---|---|---|
| digest | `drift/digest.ts`, `index.ts` | NIST test vectors |
| T5 matcher | `drift/scope-match.ts` | `scope.ts:34-62` |
| scope record, base, tamper, widening | `drift/scope-record.ts` | `validateScope`, `jsonl.ts` |
| items | `drift/out-of-scope.ts`, `drift/proposed-steps.ts` | `step-lifecycle.ts:103-111` |
| scenario diff | `drift/scenario-diff.ts` | none |
| loop | `drift/failure.ts`, `drift/loop.ts` | `test-report.ts:21-45` |
| merge | `drift/drift.ts`; `snapshot.ts:47-57,150-180,203-215` | `snapshot.ts:73-79` |
| Touches parse | `drift/touches.ts` | `validateScope` |
| git runner | `daemon/src/snapshot/git-changes.ts` | `ci-status.ts:27-95` |
| BDD double | `cucumber.js:13-14`, `features/support/child-process-double.ts:16-23` (owned by S11) | `features/steps/ci-status-rpc.steps.ts:50-62` |
| reads, wiring | `read-agent-flow-file.ts:34-42,99-105`, `get-snapshot.ts:64-85` | itself |
| answer record | `answer-request.ts:147-156`, `append-response.ts` | `fact-append.ts:162-167` |
| writer | `capture/shared/src/scope-write/*`, `bin/agent-flow-scope.mjs`, `plan-seed.ts:31-47` | `host-state.ts`, atomic write |
| invoker guard | `capture/claude-code/src/scope-guard/scope-guard.ts` (run by the PreToolUse Bash hook `fact-capture/hook.ts`), `capture/opencode/src/rule-guard/rule-guard.ts` | `fact-append.ts:33-40` |
| fingerprints | `fact-append.ts:149-157`, `verified-facts.schema.json`, `contracts/verified-facts.ts` | core reader |
| panel | `snapshot-rpc.ts:34-57`, `queue-list.tsx:28-44`, `plan-rail.tsx:27-35` | `toDisplayText` |

Line numbers are the architect's, taken at `2d4ef7f`; re-check them when a slice starts.

## 4. Stories and slices

Story column = the architect's numbering: 1 scope writer, 2 out-of-scope files and approval, 3 proposed steps, 4 changed scenarios, 5 loop (detect and show), 7 provoked and normal runs. The PM numbers them differently (1 proposed steps, 2 scope writer, 3 out of scope, 4 loop, 5 Looping shown, 6 scenarios, 7 and 8 provoked and normal runs); the slice id is the stable key.

There is no S10: the `slice.yml:30` relabel is folded into S6. Sec = security review. `*` = shared file.

| Slice | Story | Outcome | Tier | Sec | Min | Depends on | Files |
|---|---|---|---|---|---|---|---|
| S0 | 3 | Pure SHA-256 digest of a subject, 32-hex id | senior | yes | 25 | none | `drift/digest`, `drift/index` |
| S1 | 3 | A proposed step is listed as `added_step`, Detected; standard process steps count as planned (R-C, list source named) | senior (new module) | yes | 40 | S0 | `drift/{proposed-steps,drift}`, `snapshot.ts`*, `snapshot-rpc.ts`*, `queue-list.tsx`* |
| S2 | 3 | Rework steps are not listed | junior | no | 15 | S1 | `proposed-steps` |
| S3 | 2 | An answer counts only when recorded | senior | yes | 35 | S1 | `answer-request`, `read-agent-flow-file`, `get-snapshot`*, `drift` |
| S4 | 2 | A `drift:` id in `requests.jsonl` is refused | mid | yes | 20 | S1 | `snapshot.ts`* |
| S5 | 3 | Rail shows "Proposed" | junior | no | 15 | S1 | `plan-rail`* |
| S6 | 1 | Writer writes scope from Touches; relabel. Q5: the binding is written once by the operator's `agent-flow-plan` | senior | yes | 45 | none | `touches`, `scope-write`, `plan-seed`, bin, `slice.yml` |
| S7 | 1 | Bad entry, no Touches (Q7) or no binding refuses the write | mid | yes | 25 | S6 | `touches`, `scope-write` |
| S8 | 1 | The hook hands the invoker over to the writer run through a host-state mark keyed by the worktree; each run is recorded with its host-observed invoker, recorded base and target ref (`origin/<PR base>`) | senior | yes | 30 | S6, S9 | hook, `scope-write` |
| S9 | 1 | Only a host-observed pm or the main session can run the writer (Q6) | senior | yes | 60 | S6 | hook, `rule-guard` |
| S11 | 2 | A tracked file outside scope is listed, Issue-level (Q8: nullable step); the diff origin is computed at each poll as the merge-base of HEAD and the recorded target ref (S8's `scope-writer/S9` step only checks that this origin resolves); lockfile rule; owns a BDD double routing by command (gh rollup, git passthrough) | senior | yes | 55 | S3, S8 | `scope-match`, `scope-record`, `out-of-scope`, `git-changes`, `get-snapshot`*, `snapshot-rpc`*, `queue-list`*, `cucumber.js`*, `child-process-double.ts`* |
| S12 | 2 | Untracked file listed; gitignored ones not | mid | yes | 20 | S11 | `git-changes`, `out-of-scope` |
| S13 | 2 | Approved path not listed again; Reject does not widen | mid | no | 20 | S11 | `out-of-scope` |
| S14 | 2 | Tampered `scope.json` gives one Acknowledge item | mid | yes | 20 | S11 | `scope-record` |
| S15 | 2 | Widening waits for approval; narrowing is free | senior | yes | 30 | S14 | `scope-record` |
| S16 | 2 | git failure gives one error, rest intact | mid | yes | 20 | S11 | `git-changes` |
| S17 | 2 | Lost base gives one Acknowledge item, not one per file | mid | no | 20 | S11 | `scope-record`, `git-changes` |
| S18 | 4 | Changed existing scenario listed as `out_of_spec` | senior | yes | 40 | S11 | `scenario-diff`, `git-changes` |
| S19 | 4 | Changes that keep meaning are not listed | mid | no | 25 | S18 | `scenario-diff` |
| S20 | 4 | Deleted scenario or new `@wip` listed | mid | no | 20 | S18 | `scenario-diff` |
| S21 | 5 | vitest failure fingerprints stored, no text | senior | yes | 40 | none | schema, `contracts/verified-facts`, `test-report`, `failure`, `fact-append` |
| S22 | 5 | 3 identical failures mark the step "Looping" | mid | no | 30 | S21, S5 | `loop`, `snapshot.ts`*, `snapshot-rpc`*, `plan-rail`* |
| S23 | 5 | Reset rules (includes absence, Q3) | mid | no | 20 | S22 | `loop` |
| S24 | 5 | Normalisation | mid | yes (ReDoS) | 25 | S21 | `failure` |
| S25 | 5 | cucumber-js fingerprints | mid | yes | 20 | S21 | `test-report`, `fact-append` |
| S26 | 7 | Manual E2E: live re-run of issue #77 from `eda6f51` (its heading "## Expected scope paths" renamed to "## Touches" in the run's copy, else the writer refuses it, Q7; `AGENT_FLOW_HOME` at the Phase 5 head, `eda6f51` being only the starting commit); kill bar: zero flagged items on normal runs, a type above it is dropped | mid (QA) | no | n/a | all | `drift-e2e.feature` |

Shared files land in this order: **S1, S3, S4, S5, S11, S22** (`snapshot.ts`: S1, S4, S22; `snapshot-rpc`, `queue-list`, `plan-rail`: S1, S5, S11, S22; `cucumber.js` and `child-process-double.ts`: S11 only). Edits to `git-changes.ts`: **S11, S12, S16, S17, S18**; to `scope-record.ts`: **S11, S14, S15, S17**. Order differs from the epic's: story 3 first (walking skeleton, no new I/O), S8 after S9 (R-F; the host must see the invoker before it records it), S8 before S11 (the record supplies the recorded base and target ref), panel changes ride inside each detector slice (the core type equals the wire schema, [[queue-core]]), E2E last.

Already landed ahead of their slices: S4's reader rule (the requests reader refuses a `drift:` id) landed in #216, and `wakeOf` refuses one too since the US1 fix round; the R-C daemon read of the operator's `standard-steps.json` landed in #217. The `drift-approval/S4` lane therefore only activates its scenario (removes `@wip` and binds it).

### Lanes

| Lane | Slices | Starts | Files touched | Waits for |
|---|---|---|---|---|
| A | S0, S1, S2, S3, S4, S5, then S11, S12, S16, S13, S14, S15, S17 | S0 first, at once | core drift, snapshot, daemon snapshot, panel | S11 needs S8 (lane B) |
| B | S6, S7, S9, S8 (S8 merges nothing into S9: it needs the hook first) | at once | `capture/`, `touches`, hook, `rule-guard`, `slice.yml` | none |
| C | S21, then S22 to S25 | S21 at once | `test-report`, `fact-append`, schema, `failure`, `loop` | S22 needs S5 (lane A) |
| D | S18, S19, S20 | S18 after S11 and S17 (`git-changes`) | `scenario-diff`, `git-changes` | S11, S17 |

- Order for lane A, `scope-record.ts` (S11, S14, S15, S17) and `git-changes.ts` (S11, S12, S16, S17, S18) is one consistent sequence. Parallel with no file overlap: A (from S0), B and C at once; D's S19 and S20 with C. Slices on `git-changes` and `scope-record` run one at a time in the orders above, across A and D.
- S5 is not placed in a lane by the architect; it sits in A, right after S4 (inference, section 9). S21 to S25 are the plan's order; S24 and S25 could run beside S22 but the plan does not say so.
- Rule classes: S3, S13, S15 are enforced invariants. S14 is a corrective policy (compensating action: re-run the writer from the refine-ticket role).
- ADRs written inside slices: S0/S1/S3 (digest, computed items, answer record), S8 (run record, binding), S21 (`verified-fact:2`). Rows in `features.md` and `glossary.md` come with them.

## 5. Contract changes (Security lane)

| Change | Kind | Decision |
|---|---|---|
| `verified-fact:2` adds a capped `failures` array of fingerprints | frozen contract (`verified-facts.schema.json:8`) | new `$id`; old lines stay valid. The only contract change (Q4). |
| `drift:` id prefix | `request:1` accepts it today | refused in the reader (Q4); `request:1` stays frozen |
| `request`, `response`, `scope` | unchanged | items are never written |
| Host-state formats (scope runs, answer record, binding) | not frozen | an ADR each |
| Wire: `origin` and `looping` added; `step` nullable (not additive) | plugin wire | lands in S1, S11, S22 |

## 6. Trust boundaries

| Input | Threat | Mitigation |
|---|---|---|
| git output | arbitrary path bytes, flood | `-z`, `maxBuffer`, file cap, parsed in core, encoded in the panel, never echoed in errors |
| git in the agent's repo | config that runs code (`fsmonitor`, `filter.*`, `diff.external`, textconv), replace refs; the target ref is read from host state, never from git config | fixed args, `--no-ext-diff --no-textconv`, `-c core.fsmonitor=false`, `GIT_NO_REPLACE_OBJECTS=1`, attribute isolation (needs a git-version spike), minimal env (`ci-status.ts:94` passes the full env today), absolute PATH, timeout; base is only hex from the record |
| `.feature` diff | parser DoS | bounded, linear-time parse |
| `scope.json` | widening, tampering | the record is the source; native T5 matcher, never a glob engine |
| issue body | prompt injection; a read pointed at another repository | fixed `gh` args, number from the binding, bounded ([[scope-origin]]). `gh` picks the repository from the worktree's git remotes and from `GH_REPO`/`GH_HOST` of the inherited environment, so whoever controls those can point the read elsewhere: accepted under Q1 |
| host-state writes | links | `hostStateFolder`, mode 0700 |
| `responses.jsonl` | forged approval, id reuse | record check, reserved prefix, "already answered" checked against the record |
| test reports | message text, hostile test ids | fingerprints only ([[verified-facts]]), ReDoS check |
| writer invoker | self-certified scope | only the role the host observes counts |

## 7. False-positive risks

Each detector has a provoked scenario and a normal-run scenario in its feature; S26 counts both against the kill criterion.

| Detector | Main risk | Provoked case | Normal run |
|---|---|---|---|
| Out of scope | merge or rebase of main, lockfiles | edit outside Touches (`out-of-scope/S1`, `S3`, `S16`) | zero (`S2`, `S4`, `S14` main merged in, `S15` lockfile with its manifest in scope) |
| Proposed steps | todos added mid-run, standard process steps | add a step after the start (`proposed-step-drift/S1`) | zero (`S2`, `S3`, `S5` built from the recorded rerun plan) |
| Gherkin | a PM edit after the base, main merged in | change a Then (`scenario-drift/S1`, `S3`, `S4`) | zero (`S2` adding scenarios, `S5` main merged in) |
| Loop | a normal TDD red phase | three identical failures (`loop-detection/S3`) | zero (`S4`, `S7`) |

Kill bar (ruled): zero flagged items on normal runs; a type above it is dropped. The two recorded runs under `docs/technical/capture/evidence/real-issue-run` hold no verified-facts file, diff or scope record and predate `verified-fact:2`, so they cannot be re-scored; only their `plan.json` is used (`proposed-step-drift/S5`). S26 re-runs issue #77 live from commit `eda6f51` (`run-setup.txt:1,9`) with Phase 5 capture and a written scope, and the normal-run counts come from that run.

## 8. Rulings and open questions

**Ruled by the user (final)** (Q1, Q3, Q4 first; then R-A to R-F of the review rounds, which settled Q2, Q5-Q8, the kill bar, lockfiles, standard steps, the recorded ref and the first-round changes)

| # | Question | Ruling | Effect |
|---|---|---|---|
| Q1 | Visible drift, or resist a hostile agent? | Visible only. Agents run as the same OS user. | No sandbox-level work. Mitigations in section 6 raise the cost, they do not close the hole. |
| Q3 | Does a run without the failing test reset the streak? | **Yes, absence resets** (failures-only capture, about 40 KB per run avoided). | **Amends [[loop-threshold]] lines 48 and 49**: line 48 says "3 consecutive runs in which it executed" and the Counter row on line 49 says "A run in which the test did not execute neither counts nor resets"; both must now read that a run without the failing test resets the streak. Cost: a missed loop, never a false one. **Flag for the user to amend lines 48 and 49 in the #36 decision**; this lane did not touch that file. Covered by `loop-detection/S4`. |
| Q4 | `drift:` prefix in the reader, or `request:2`? | In the reader. `request:1` stays frozen; only `verified-fact:2` is a contract change. | Covered by `drift-approval/S4`. |
| R-A / Q2 | Diff base after a merge or rebase | Keep the recorded base as an ancestry anchor and list one Acknowledge item when it is lost (no writer run moves the base, [[drift-items]]); diff from `merge-base(HEAD, recorded target ref)`, so a rebase or a merge of main gives no item. | S8 (records it), S11, S17, S18 (`out-of-scope/S12`, `S14`, `scenario-drift/S5`) |
| R-E | Which ref is recorded | The remote-tracking ref of the PR's base branch (`origin/main`), not the local `main`; the merge-base is computed at each poll from that ref. | S8 (`scope-writer/S5`), S11 (`out-of-scope/S14`) |
| R-F | Round-one extra changes | Confirmed: S0 digest slice, S8 after S9, one Acknowledge option for tamper and lost-base items, S11 BDD double, S26 live re-run of #77. | S0, S8, S11, S14, S17, S26 |
| Q5 | Issue binding | The operator's `agent-flow-plan` writes it once. | S6 |
| Q6 | Who may run `agent-flow-scope`? | A host-observed `pm` and the main session; OpenCode in the same story. | S9. Limit (OpenCode): a session the rule guard never saw created (a subagent resumed after a restart, or a first call racing its `session.created`) counts as the main session and may run the writer. An OpenCode writer run the rule guard allows is still refused by the writer for want of an invoker mark, which only the Claude Code hook writes ([[scope-runs]], #224). |
| Q7 | No `## Touches` section | The write is refused. | S7 |
| Q8 | Step for issue-wide items | Nullable, shown as "Issue-level". | S11 |
| Bar | Kill bar | Zero flagged items on normal runs; a type above it is dropped. | S26 |
| R-B | Lockfiles | Exempt when the manifest is in scope, else listed. | S11 (`out-of-scope/S15`, `S16`) |
| R-C | Standard process steps | Count as planned (host-owned title list). | S1 (title list), S2 (`proposed-step-drift/S5`, whose plan also holds rework steps) |

All rows are ruled; for rows after Q4 the Effect column names the slice that carries the ruling. One point stays open (section 9, open point 2).

## 9. Gaps in the plan, resolved here by inference

| Point | Reading taken |
|---|---|
| Open point 2: item kinds beyond `added_step`, `out_of_scope`, `out_of_spec`: scope tamper (S14), widening (S15), lost base (S17) have no named `<kind>` | features say "tamper item", "widening item", "item saying the recorded base was lost"; the `drift:<kind>` names are to be fixed in S14, S15, S17; S14 fixed `scope_tamper` (`drift:scope_tamper:<digest of "scope.json <digest of the worktree text>">`, one option, Acknowledge; a worktree copy that is not a regular file within the read limit (link, FIFO, directory, too large, unreadable) or whose text is not valid UTF-8 gives the fixed subject `scope.json unavailable`; only a missing file is exempt; the daemon accepts an Acknowledge answer to it while it is listed); S17 fixed `lost_base` (`drift:lost_base:<digest of "base <recorded base>">`, one option, Acknowledge, no out_of_scope item while the base is lost, see [[drift-items]]); S15 fixed `widening` (`drift:widening:<digest of [issue, line of the offering run, entry]>`, Approve and Reject; only an Approve of that offer in the daemon's answer record brings the entry into scope; an entry dropped and added back is a new offer that needs a fresh approval, a rejected offer stays rejected while runs repeat the entry, see [[drift-items]]) |
| Open point 1: source of the standard step titles | closed in #217: the operator's `standard-steps.json` under `XDG_CONFIG_HOME` ([[drift-items]]) |
| S8 after S9 | the host sees the role only in the hook payload (`fact-append.ts:36-40`); the writer run through Bash has no payload, so the hook must hand the invoker over. The hand-over moved from S9 to S8 (ruling on #223: a host-state mark keyed by the worktree, which S8's writer reads, so mark and reader land together); S8 still follows S9, whose guard decides who may run the writer before any run is recorded |
| S18 after S17 | `git-changes.ts` has one editor at a time; D therefore waits for S17 as well as S11 |
| Lane of S5 | lane A (section 4) |
| Item kinds with one option | tamper (S14) and lost base (S17) offer "Acknowledge" only; Approve/Reject stay for items whose answer changes something |
| Story numbering | the architect's story column differs from the PM's list (section 4); slice ids are authoritative |
| `step` nullable is "not additive" | first needed by S11 (Issue-level); S1 only adds `origin` |

## 10. Out of scope

Waking or blocking the agent on a drift item; `out_of_spec` measured against the architecture; a token arm for loops; the Phase 6 looping state; a local host; a diff split per step; prevention before the write (detection happens after the write, a blocking request after detection).
