---
id: "drift-detection"
type: "technical"
owner: "architect"
status: "draft"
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
| 1 | Item id `drift:<kind>:<sha256/128 of subject>`, from a pure SHA-256 in core (core may not use `node:crypto`, [[workspace-layout-core-boundary]]). Options: Approve / Reject. |
| 2 | An answer counts only if the daemon's host record, kept outside the worktree, holds it (closes the gap in [[answer-delivery]]). |
| 3 | The scope writer records each run in host state: time, invoking role as the host saw it, base commit, scope text. The first run sets the diff base. The detector reads the scope from the record; the worktree `scope.json` is only checked for tampering. |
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
    SR["scope-runs: at, invoker, base, scope"]
    VR["facts record"]
    AR["answers record"]
  end
  subgraph D["daemon, I/O only"]
    RD["confined reads"]
    GIT["git: names, untracked, feature diff"]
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
| reads, wiring | `read-agent-flow-file.ts:34-42,99-105`, `get-snapshot.ts:64-85` | itself |
| answer record | `answer-request.ts:147-156`, `append-response.ts` | `fact-append.ts:162-167` |
| writer | `capture/shared/src/scope-write/*`, `bin/agent-flow-scope.mjs`, `plan-seed.ts:31-47` | `host-state.ts`, atomic write |
| invoker guard | Claude Code hook, `opencode/src/rule-guard/rule-guard.ts` | `fact-append.ts:33-40` |
| fingerprints | `fact-append.ts:149-157`, `verified-facts.schema.json`, `contracts/verified-facts.ts` | core reader |
| panel | `snapshot-rpc.ts:34-57`, `queue-list.tsx:28-44`, `plan-rail.tsx:27-35` | `toDisplayText` |

Line numbers are the architect's, taken at `2d4ef7f`; re-check them when a slice starts.

## 4. Stories and slices

Story column = the architect's numbering: 1 scope writer, 2 out-of-scope files and approval, 3 proposed steps, 4 changed scenarios, 5 loop (detect and show), 7 provoked and normal runs. The PM numbers them differently (1 proposed steps, 2 scope writer, 3 out of scope, 4 loop, 5 Looping shown, 6 scenarios, 7 and 8 provoked and normal runs); the slice id is the stable key.

There is no S10: the `slice.yml:30` relabel is folded into S6. Sec = security review. `*` = shared file.

| Slice | Story | Outcome | Tier | Sec | Min | Depends on | Files |
|---|---|---|---|---|---|---|---|
| S1 | 3 | A proposed step is listed as `added_step`, Detected | senior (new module, SHA-256) | yes | 40 | none | `drift/{digest,proposed-steps,drift,index}`, `snapshot.ts`*, `snapshot-rpc.ts`*, `queue-list.tsx`* |
| S2 | 3 | Rework steps are not listed | junior | no | 15 | S1 | `proposed-steps` |
| S3 | 2 | An answer counts only when recorded | senior | yes | 35 | S1 | `answer-request`, `read-agent-flow-file`, `get-snapshot`*, `drift` |
| S4 | 2 | A `drift:` id in `requests.jsonl` is refused | mid | yes | 20 | S1 | `snapshot.ts`* |
| S5 | 3 | Rail shows "Proposed" | junior | no | 15 | S1 | `plan-rail`* |
| S6 | 1 | Writer writes scope from Touches; relabel | senior | yes | 45 | none | `touches`, `scope-write`, `plan-seed`, bin, `slice.yml` |
| S7 | 1 | Bad entry, no Touches or no binding refuses the write | mid | yes | 25 | S6 | `touches`, `scope-write` |
| S8 | 1 | Each run is recorded with its base | senior | yes | 30 | S6 | `scope-write` |
| S9 | 1 | Architect and implementers cannot run the writer | senior | yes | 60 | S6 | hook, `rule-guard` |
| S11 | 2 | A tracked file outside scope is listed, Issue-level | senior | yes | 45 | S3, S8 | `scope-match`, `scope-record`, `out-of-scope`, `git-changes`, `get-snapshot`*, `snapshot-rpc`*, `queue-list`* |
| S12 | 2 | Untracked file listed; gitignored ones not | mid | yes | 20 | S11 | `git-changes`, `out-of-scope` |
| S13 | 2 | Approved path not listed again; Reject does not widen | mid | no | 20 | S11 | `out-of-scope` |
| S14 | 2 | Tampered `scope.json` gives one item | mid | yes | 20 | S11 | `scope-record` |
| S15 | 2 | Widening waits for approval; narrowing is free | senior | yes | 30 | S14 | `scope-record` |
| S16 | 2 | git failure gives one error, rest intact | mid | yes | 20 | S11 | `git-changes` |
| S17 | 2 | Lost base gives one item, not one per file | mid | no | 20 | S11, Q2 | `scope-record`, `git-changes` |
| S18 | 4 | Changed existing scenario listed as `out_of_spec` | senior | yes | 40 | S11 | `scenario-diff`, `git-changes` |
| S19 | 4 | Changes that keep meaning are not listed | mid | no | 25 | S18 | `scenario-diff` |
| S20 | 4 | Deleted scenario or new `@wip` listed | mid | no | 20 | S18 | `scenario-diff` |
| S21 | 5 | vitest failure fingerprints stored, no text | senior | yes | 40 | none | schema, `contracts/verified-facts`, `test-report`, `failure`, `fact-append` |
| S22 | 5 | 3 identical failures mark the step "Looping" | mid | no | 30 | S21, S5 | `loop`, `snapshot.ts`*, `snapshot-rpc`*, `plan-rail`* |
| S23 | 5 | Reset rules (includes absence, Q3) | mid | no | 20 | S22 | `loop` |
| S24 | 5 | Normalisation | mid | yes (ReDoS) | 25 | S21 | `failure` |
| S25 | 5 | cucumber-js fingerprints | mid | yes | 20 | S21 | `test-report`, `fact-append` |
| S26 | 7 | Manual E2E | mid (QA) | no | n/a | all | `drift-e2e.feature` |

Shared files land in this order: **S1, S3, S5, S11, S22**. Order differs from the epic's: story 3 first (walking skeleton, no new I/O), S8 before S11 (the record supplies the diff base), panel changes ride inside each detector slice (the core type equals the wire schema, [[queue-core]]), E2E last.

### Lanes

| Lane | Slices | Starts | Files touched | Waits for |
|---|---|---|---|---|
| A | S1, S2, S3, S4, S5, then S11 to S17 | at once | core drift, snapshot, daemon snapshot, panel | S11 needs S8 (lane B) |
| B | S6, S7, S8, S9 | at once | `capture/`, `touches`, hook, `rule-guard`, `slice.yml` | none |
| C | S21; then S24, S25 (parallel with S22); S22, S23 | S21 at once | `test-report`, `fact-append`, schema, `failure`, `loop` | S22 needs S5 (lane A) |
| D | S18, S19, S20 | after S11 | `scenario-diff`, `git-changes` | S11 |

- Parallel with no file overlap: A and B; A and C up to S22; D and C. S12, S14, S16 and S18 all touch `git-changes` or `scope-record`: within A and D they run one at a time.
- S5 is not placed in a lane by the architect; it sits in A, right after S4 (inference, see section 9).
- Rule classes: S3, S13, S15 are enforced invariants. S14 is a corrective policy (compensating action: re-run the writer from the refine-ticket role).
- ADRs written inside slices: S1/S3 (computed items, answer record), S8 (run record, binding), S21 (`verified-fact:2`). Rows in `features.md` and `glossary.md` come with them.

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
| git in the agent's repo | config that runs code (`fsmonitor`, `filter.*`, `diff.external`, textconv), replace refs | fixed args, `--no-ext-diff --no-textconv`, `-c core.fsmonitor=false`, `GIT_NO_REPLACE_OBJECTS=1`, attribute isolation (needs a git-version spike), minimal env (`ci-status.ts:94` passes the full env today), absolute PATH, timeout; base is only hex from the record |
| `.feature` diff | parser DoS | bounded, linear-time parse |
| `scope.json` | widening, tampering | the record is the source; native T5 matcher, never a glob engine |
| issue body | prompt injection | fixed `gh` args, number from the binding, bounded ([[scope-origin]]) |
| host-state writes | links | `hostStateFolder`, mode 0700 |
| `responses.jsonl` | forged approval, id reuse | record check, reserved prefix, "already answered" checked against the record |
| test reports | message text, hostile test ids | fingerprints only ([[verified-facts]]), ReDoS check |
| writer invoker | self-certified scope | only the role the host observes counts |

## 7. False-positive risks

Each detector has a provoked scenario and a normal-run scenario in its feature; S26 counts both against the kill criterion.

| Detector | Main risk | Provoked case | Normal run |
|---|---|---|---|
| Out of scope | merge or rebase of main, lockfiles | edit outside Touches (`out-of-scope/S1`, `S3`) | zero, or lockfile-type items counted (`out-of-scope/S2`, `S4`, `S12`) |
| Proposed steps | todos added mid-run | add a step after the start (`proposed-step-drift/S1`) | count per run (`S2`, `S3`) |
| Gherkin | a PM edit after the base | change a Then (`scenario-drift/S1`, `S3`, `S4`) | adding scenarios only gives zero (`S2`) |
| Loop | a normal TDD red phase | three identical failures (`loop-detection/S3`) | a red-green slice gives zero, or a count (`S4`) |

Pass bar for the kill criterion (PM, G8, recommended): zero flagged items on the 2 recorded real runs (`docs/technical/capture/evidence/real-issue-run`) plus the normal scenarios; a detector above it is dropped. The architect's softer wording ("zero, or counted") is not reconciled: see section 9.

## 8. Rulings and open questions

**Ruled by the user (final)**

| # | Question | Ruling | Effect |
|---|---|---|---|
| Q1 | Visible drift, or resist a hostile agent? | Visible only. Agents run as the same OS user. | No sandbox-level work. Mitigations in section 6 raise the cost, they do not close the hole. |
| Q3 | Does a run without the failing test reset the streak? | **Yes, absence resets** (failures-only capture, about 40 KB per run avoided). | **Amends [[loop-threshold]] line 49**: the Counter row says "A run in which the test did not execute neither counts nor resets"; it must now read that such a run resets the streak. Cost: a missed loop, never a false one. **Flag for the user to amend line 49 in the #36 decision**; this lane did not touch that file. Covered by `loop-detection/S4`. |
| Q4 | `drift:` prefix in the reader, or `request:2`? | In the reader. `request:1` stays frozen; only `verified-fact:2` is a contract change. | Covered by `drift-approval/S4`. |

**Recommended, not yet ruled**

| # | Question | Recommendation | Cost if wrong |
|---|---|---|---|
| Q2 | Diff base after a merge or rebase? | Keep the recorded base; when it is no longer an ancestor, one item asking for a writer re-run (S17) | a flood of false items |
| Q5 | Issue binding | written once by the operator's `agent-flow-plan` | the writer reads the wrong issue |
| Q6 | Who may run `agent-flow-scope`? | `pm` and the main session; OpenCode in the same story | an agent self-certifies its scope |
| Q7 | No `## Touches` section | refuse the write | an empty scope flags every change |
| Q8 | Step for issue-wide items | nullable, shown as "Issue-level" | the step shown changes between polls |

## 9. Gaps in the plan, resolved here by inference

| Point | Reading taken |
|---|---|
| Item kinds beyond `added_step`, `out_of_scope`, `out_of_spec`: scope tamper (S14), widening (S15), lost base (S17) have no named `<kind>` | features say "tamper item", "widening item", "item asking for a writer re-run"; the `drift:<kind>` names are to be fixed in S14, S15, S17 |
| Kill-criterion bar | undefined in the architect's plan; PM's G8 bar used (section 7) |
| Lane of S5 | lane A (section 4) |
| Story numbering | the architect's story column differs from the PM's list (section 4); slice ids are authoritative |
| `step` nullable is "not additive" | first needed by S11 (Issue-level); S1 only adds `origin` |

## 10. Out of scope

Waking or blocking the agent on a drift item; `out_of_spec` measured against the architecture; a token arm for loops; the Phase 6 looping state; a local host; a diff split per step; prevention before the write (detection happens after the write, a blocking request after detection).
