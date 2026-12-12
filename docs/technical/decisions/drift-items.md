---
id: "drift-items"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-11"
relations:
  depends-on: ["drift-detection", "drift-digest", "queue-core"]
  related: ["queue-snapshot", "snapshot-rpc", "request-scope-contracts", "scope-runs"]
answers:
  - "Where are drift items computed, and why are they never written to requests.jsonl?"
  - "What is the subject of an added_step item, and how large may a subject be?"
  - "Where do drift items sit in the To decide queue, and how does the cap of 50 apply to them?"
  - "How does the panel tell a detected item from a request?"
  - "Where should the host-owned list of standard step titles come from?"
  - "How are files changed outside the recorded scope found, and which ones are exempt?"
decided_in:
  - "#216"
  - "#217"
  - "#218"
  - "#225"
  - "#228"
  - "#231"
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
| Error order | on an accepted plan: the `standard-steps.json` errors, then the `scope-runs` errors, the `git-changes` errors of the git output (file cap), the drift errors (`plan.json` subjects, then `git-changes` subjects, then `answer-record`), then the decision errors and the rest. The daemon appends its runner failures last: `ci-status`, then `git-changes` (`get-snapshot.ts`) | the inputs of the drift items before the items, and a failure of a host read after every file error |
| Wire | `QueuedRequest.origin: 'request' \| 'detected'`, required; `step: string \| null`, null for an issue-level item (Q8, #225), shown "Step: Issue-level". The nullable `step` is a **non-additive** plugin wire change: a client that reads `step` as a string breaks on null | the core type equals the zod schema (`panel/shared/snapshot-rpc.test.ts`) |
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

### Out-of-scope items (S11, #225)

Design section 6 ([[drift-detection]]) names the threats; this section records what S11 built against them.

| Concern | Decision |
|---|---|
| Scope record | the daemon reads `scope-runs.jsonl` from the worktree's host state folder ([[scope-runs]]) with the confined reader, at most `MAX_TEXT_LENGTH`. Core (`scopeRecordOf`, `core/src/drift/scope-record.ts`) validates every line again: `at` text, `invoker` `pm` or `main`, `base` 40 or 64 lowercase hex, `target` `origin/<branch>` under the writer's branch filter, `scope` a valid `scope.json`, no other field. One bad line and no line is trusted: no item, the line's error. The recorded base is the first run's, the target ref the last run's; the scope entries in force follow the Scope widening row. The base is an ancestry anchor: the Lost base row checks it is still an ancestor of HEAD. The writer checks HEAD and its branch name with the same two patterns (`COMMIT_PATTERN`, `BRANCH_NAME`, exported by core). No record: git is not run, no item, no error. The record is the scope that applies; the worktree `scope.json` is read only to detect a hand edit (the Scope tamper row) |
| Scope tamper (S14, #229) | the daemon reads the worktree's `.agent-flow/scope.json` with the confined reader (`MAX_TEXT_LENGTH`). `scopeTamperOf` (`core/src/drift/scope-record.ts`) lists one issue-level item when a record exists and the file is not the exact text of the last recorded run: `drift:scope_tamper:<digestOf(subject)>`, `text` `scope.json`, one option, Acknowledge, listed before the out_of_scope items. The subject is `scope.json <digestOf(text)>`, so a second edit is a new item; a file that is unreadable or too large (link, FIFO, directory) or whose text holds U+FFFD (not valid UTF-8) has the fixed subject `scope.json unavailable`. A missing file is exempt. The recorded scope applies either way. An Acknowledge answer counts while the item is listed (`isListedDriftId` gets the tamper candidates, see [[drift-approval]]) |
| Scope widening (S9, S10, S17, #230) | `scopeRecordOf(scopeRuns, answerRecord)` starts the scope in force from the first run's entries. Each later run keeps the entries already in force it repeats; an entry it adds is an offer, whose subject is `JSON.stringify([issue, line of the offering run in scope-runs.jsonl, entry])` and whose id is `driftIdOf('widening', subject)` (`drift.ts`, the one id builder, which gives no id to a subject `driftOf` refuses). A run that repeats a pending entry keeps its offer; the entry joins the scope once the daemon's answer record holds that offer's id with the answer `Approve`. Fresh approval each time (the D4 ruling): an approval answers one offer, so an entry a run drops and a later run adds back is a new offer with a new id, even after an approval, and the answered-once rule (`isResponseIdTaken`) holds per offer. A rejected offer stays rejected: while runs repeat the entry its id stays answered, so no item comes back and the entry stays out; only a drop and a re-add offers it again. The issue is part of the subject, and a run naming another issue carries nothing in force and no offer: every entry of it is a new offer. A narrowing is free. Entries are compared as text, so a broader or rewritten glob is a widening too. `wideningOf` lists one issue-level item per pending offer: the offer's subject, `text` the entry, Approve and Reject. Only the answer record counts: the snapshot never passes `responses.jsonl` to `scopeRecordOf`. The answer RPC computes the offers from the same answer record it read and hands them to `isListedDriftId` with the tamper candidates, so it accepts exactly the widening ids the snapshot lists |
| Git runner | `daemon/src/snapshot/git-changes.ts`, run only when a record exists: the absolute git that `resolveOnPath` found at load, from the worktree, with fixed arguments `--no-optional-locks -c core.fsmonitor=false diff --name-only -z --no-ext-diff --no-textconv --no-renames --ignore-submodules=dirty --merge-base refs/remotes/<target> --`. `--merge-base` diffs the worktree from `merge-base(HEAD, target)`, computed at each poll (R-A, R-E); the full `refs/remotes/` name keeps a local branch named `origin/main` from standing in. Environment: only the absolute entries of `PATH`, `GIT_NO_REPLACE_OBJECTS=1` and `GIT_NO_LAZY_FETCH=1` (no `HOME`, so no global config; no inherited `GIT_*`). Timeout 10 s, buffer 1 MiB. Cost of `--ignore-submodules=dirty`: uncommitted edits inside a submodule's work tree are not listed, only a moved submodule commit is; a detection false negative under Q1, not a bypass, taken so git never runs inside a submodule. Any failure gives one `git-changes` error with a fixed text (`git is not installed`, `cannot be read from git`), never git's own message |
| Paths | core splits the `-z` output on NUL, reads at most 1000 paths (`MAX_CHANGED_FILES`; past it, one `git-changes` error naming none), and matches each path against the recorded entries with the native T5 matcher (`core/src/drift/scope-match.ts`), never a glob engine |
| Item | each path no entry matches: `drift:out_of_scope:<digestOf(path)>`, `step: null`, `role: ''`, `text` the path, options Approve and Reject, after the `added_step` items. Subjects pass the same 1024-byte and well-formed checks, their errors under `git-changes`. An id listed twice (two paths whose invalid UTF-8 decoded to the same text) is listed once |
| Lockfile (R-B) | a path named `package-lock.json` is exempt when a path named `package.json` at or below the lockfile's folder changed and is in scope; otherwise it is listed. No list of workspaces is read: the agent's repository is not this one |
| Error caps | each source caps its own errors at `MAX_ERRORS` plus one notice (`capErrors` per file): `scope-runs`, the `plan.json` subjects and the `git-changes` subjects each, so the drift sources of one snapshot can carry up to 2 x (`MAX_ERRORS` + 1) subject errors besides the record's. Not capped across sources: each error stays under the file it names |
| Record read twice | the daemon parses `scope-runs.jsonl` once to find the target ref, and `buildSnapshot` parses the same text again: a small host file per poll, kept so core's input stays the file text like every other `SnapshotFiles` field |
| Lost base (S17, #231) | the runner also runs `merge-base --is-ancestor <recorded base> HEAD` (same hardened prefix, environment and bounds, started with the two other reads). Exit 1 gives `{ baseLost: true }`; any other failure is a `git-changes` error as before. A lost base wins over a failed diff: a rewritten branch may share no merge-base with the target. The daemon hands core `SnapshotFiles.baseLost`; core (`lostBaseOf`, `scope-record.ts`) then lists one issue-level item `drift:lost_base:<digestOf("base <recorded base>")>`, `text` `The recorded base is no longer an ancestor of HEAD: changes outside the scope are not listed`, one option, Acknowledge, and lists no out_of_scope item (the paths and their errors are dropped). The daemon owns the path drop: on a lost base it returns only `{ baseLost: true }`, no changes and no untracked files; core's `baseLost ? lostBaseOf : outOfScope.candidates` is a second, defensive owner of the same rule. The answer RPC lists `lostBaseOf(record)` among its issue-level items, so it accepts exactly the one real `drift:lost_base:` id of the recorded base and refuses any other. Cost: a third git process per poll. A base whose object git cannot find (exit 128) is a git failure, not a lost base. Known limit (ruled by the user on #231): no writer run moves the recorded base (the first run's is kept, [[scope-runs]]), so the item keeps its id and a writer re-run does not clear it; after an Acknowledge, out_of_scope detection is off for that worktree until a later slice re-anchors the base. The answer RPC accepts the `lost_base` id whether or not the base is lost (it lists `lostBaseOf(record)` from the record alone, since only the daemon's git run knows the base is lost), so a panel could Acknowledge it before any rewrite, and a later lost base would then show no item. An honest squash, `rebase --root` or `reset` past the base triggers it. Also a known limit: git's ancestry check does not neutralise `.git/shallow` or `.git/info/grafts`, so an agent could make it exit 1 without rewriting history (suspected, not verified; hostile-agent territory, out of scope under Q1) |
| Not yet | attribute isolation (design section 6, waiting on a git-version spike; a `shortcut:` comment in `git-changes.ts`) |

Known limits (ruled by the user on #225):

- **An answer to an out_of_scope item counts since S13 (#228)** (this bullet said "refused until S13" on #225): `driftOf` drops the item whose id the daemon's answer record holds, whatever the answer, so an `Approve` or a `Reject` line for `drift:out_of_scope:<digestOf(path)>` takes that item out of the queue and nothing widens the recorded scope, which stays byte for byte untouched ([[approved-out-of-scope-paths]]). An out_of_scope id passes `isListedDriftId` by shape alone ([[drift-approval]]).
- **A repository that tracks `.agent-flow/`** lists its own `plan.json` and `scope.json` (and any other tracked file there) as out of scope whenever they change, since nothing exempts that folder. This repository ignores `.agent-flow/`.
- **`role` is empty** on an issue-level item: no step, no role; the wire keeps `role` a string.
- **Submodule work trees** are not inspected (`--ignore-submodules=dirty`, above).
- **Two paths whose invalid UTF-8 decodes to the same text** share one id and are listed once (Q1).

### Considered and rejected

| Option | Why rejected |
|---|---|
| Append items to `requests.jsonl` | Q4; agent-writable, and polling would write |
| Subject = step title | a title edit would orphan the answer; titles repeat |
| Truncate a long subject | two subjects with the same first 1024 bytes would share an id, so an approval would pass to the other |
| A separate `driftItems` field on the snapshot | two lists for one queue; the panel and the answer form would need a second path |
| Drift items first in the queue | they would push older agent requests past the cap |
| Standard titles in `.agent-flow/` or `plan.json` | agent-writable |
| Diff from the recorded base, or from the local `main` | a merge or rebase of main would list every file main changed (R-A, R-E) |
| A glob library for scope entries | gives `!`, `[]` or `{}` a meaning an agent-influenced entry could use ([[request-scope-contracts]]) |
| A hard-coded list of workspace manifests for R-B | Agent Flow runs on other repositories |

## Consequences / Constraints

- **MUST**: every later detector passes its subject through `driftOf`'s cap; none calls `digestOf` on an uncapped subject.
- **MUST NOT**: write a drift item to any file.
- **MUST**: build every item id with `DRIFT_ID_PREFIX`, the prefix the requests reader refuses.
- **MUST NOT**: let an agent, a hook or a capture command write `standard-steps.json`; only the operator does.
