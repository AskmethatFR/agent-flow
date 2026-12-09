# Project Documentation Graph — INDEX

## T1

| ID | Title | Status | Updated | Links | Path |
|---|---|---|---|---|---|
| `answer-delivery` | Answer delivery: daemon-confined response writer, wake after write | current | 2026-12-08 | [[request-scope-contracts]], [[paseo-messaging]], [[paseo-agent-state]], [[snapshot-rpc]], [[queue-core]] | `docs/technical/decisions/answer-delivery.md` |
| `panel-agent-state` | Panel agent state: role and state as two elements, no mapping, AC4 guard | current | 2026-11-09 | [[snapshot-agent-state]], [[snapshot-agent-status-read]], [[host-adapter-boundary]], [[snapshot-contract]], [[snapshot-rpc]] | `docs/technical/decisions/panel-agent-state.md` |
| `plan-writer-confinement` | Plan writer: confinement chain, atomic replace, reader contract | current | 2026-10-31 | [[host-adapter-boundary]], [[workspace-layout-core-boundary]], [[capture-events]], [[snapshot-contract]] | `docs/technical/decisions/plan-writer-confinement.md` |
| `queue-core` | Core queue: pending rule, order, cap of 50, unusable files | current | 2026-12-08 | [[request-scope-contracts]], [[snapshot-contract]], [[snapshot-rpc]], [[decisions-jsonl-schema]] | `docs/technical/decisions/queue-core.md` |
| `queue-snapshot` | Queue in the snapshot: two additive fields, kept on a rejected plan | current | 2026-12-08 | [[queue-core]], [[snapshot-contract]], [[host-adapter-boundary]], [[snapshot-rpc]] | `docs/technical/decisions/queue-snapshot.md` |
| `request-capture` | Request capture: one checked writer, a template the agent cannot forge, end the turn without waiting | current | 2026-12-08 | [[request-scope-contracts]], [[agent-rules]], [[queue-core]], [[plan-writer-confinement]], [[decisions-jsonl-schema]] | `docs/technical/decisions/request-capture.md` |
| `request-scope-contracts` | Frozen requests/responses/scope contracts: id bound, glob dialect, path rules | current | 2026-11-02 | [[decisions-jsonl-schema]], [[scope-origin]], [[paseo-messaging]], [[host-adapter-boundary]], [[workspace-layout-core-boundary]] | `docs/technical/decisions/request-scope-contracts.md` |
| `snapshot-agent-state` | Snapshot agent state: raw status in, display state and current agent out | current | 2026-11-07 | [[snapshot-contract]], [[host-adapter-boundary]], [[paseo-agent-state]], [[snapshot-rpc]], [[snapshot-decisions]] | `docs/technical/decisions/snapshot-agent-state.md` |
| `snapshot-contract` | Core snapshot contract: shape, failure codes, instant rule | current | 2026-11-02 | [[host-adapter-boundary]], [[workspace-layout-core-boundary]], [[decisions-jsonl-schema]], [[feature-catalog]] | `docs/technical/decisions/snapshot-contract.md` |
| `snapshot-decisions` | Snapshot decisions: per-step grouping, orphans, decisions-file failures | current | 2026-11-02 | [[snapshot-contract]], [[decisions-jsonl-schema]], [[snapshot-rpc]], [[host-adapter-boundary]], [[glossary]] | `docs/technical/decisions/snapshot-decisions.md` |
| `snapshot-facts` | Snapshot facts: per-step shape, declared facts first, deferrals | current | 2026-11-11 | [[snapshot-contract]], [[snapshot-decisions]], [[verified-facts]], [[snapshot-rpc]], [[decisions-jsonl-schema]] | `docs/technical/decisions/snapshot-facts.md` |
| `snapshot-rpc` | Snapshot RPC: workspaceId addressing, wire, reader chain, packaging | current | 2026-11-02 | [[host-adapter-boundary]], [[snapshot-contract]], [[paseo-api-version]], [[plan-writer-confinement]], [[workspace-layout-core-boundary]], [[paseo-agent-state]] | `docs/technical/decisions/snapshot-rpc.md` |

- `features/phase-0/plan-contract.feature` — #23 Frozen contract: plan.json accepts a valid sample, rejects an unknown step status (S1, S2)
- `features/phase-0/decisions-contract.feature` — #32 Frozen contract: decisions.jsonl accepts a valid sample, reports a malformed line by number (S1, S2)
- `features/phase-0/request-contracts.feature` — #24 Frozen contracts: requests.jsonl, responses.jsonl, scope.json accept a valid sample, reject a malformed line or field (S1, S2, S3)
- `features/phase-1/plan-writer.feature` — #34 Plan writer confined to .agent-flow: writes the updated plan, refuses outside targets, invalid plans and a missing plan.json (S1-S5)

## T2

| ID | Title | Status | Updated | Links | Path |
|---|---|---|---|---|---|
| `agent-rules` | Agent rules: runtime-neutral source, per-runtime shims, decision command | current | 2026-11-08 | [[decisions-jsonl-schema]], [[capture-events]], [[host-adapter-boundary]], [[snapshot-decisions]], [[workspace-layout-core-boundary]] | `docs/technical/capture/agent-rules.md` |
| `capture-events` | Runtime events for step started/done (Claude Code, OpenCode v2) | current | 2026-10-26 | — | `docs/technical/capture/events.md` |
| `loop-threshold` | Loop threshold (plan.md Q6) | current | 2026-10-26 | `capture-events` | `docs/technical/decisions/loop-threshold.md` |
| `real-issue-run` | Real-issue capture run: setup, AC4 evidence, QA procedure | current | 2026-11-05 | [[capture-events]], [[agent-rules]], [[plan-writer-confinement]] | `docs/technical/capture/real-issue-run.md` |
| `scope-origin` | Origin of scope.json (plan.md Q5) | current | 2026-10-26 | `capture-events` | `docs/technical/decisions/scope-origin.md` |
| `verified-facts` | Verified facts: sources, capture-time step attachment, separator | current | 2026-11-23 | [[loop-threshold]], [[snapshot-decisions]], [[decisions-jsonl-schema]], [[capture-events]], [[real-issue-run]] | `docs/technical/decisions/verified-facts.md` |

- `features/phase-1/contract-check.feature` — #17 Contract check: every file under .agent-flow reported checked, violation reported with file and line, unsafe layout refused (S1-S3)
- `features/phase-1/real-issue-capture.feature` — #17 Real-issue capture, run by hand per runtime (`@manual`): a real issue produces correct .agent-flow files (S1)

## T3

| ID | Title | Status | Updated | Links | Path |
|---|---|---|---|---|---|
| `paseo-api-version` | Paseo version, plugin API, permission model, plugin root/entries (#18, #42) | current | 2026-11-02 | — | `docs/technical/paseo/api-version.md` |
| `paseo-agent-state` | Reading agent state through the Paseo SDK: calls, statuses, permissions, agent identification (#26) | current | 2026-10-27 | `paseo-api-version`, `capture-events` | `docs/technical/paseo/agent-state.md` |
| `paseo-messaging` | Messaging an agent via the Paseo SDK, how a blocked agent waits (#27) | current | 2026-10-27 | `paseo-api-version`, `paseo-agent-state`, `host-adapter-boundary` | `docs/technical/paseo/messaging.md` |
| `paseo-mobile` | Paseo mobile render: desktop/mobile differences, kill-criterion verdict (#31) | current | 2026-10-26 | `paseo-api-version`, `paseo-agent-state` | `docs/technical/paseo/mobile.md` |
| `snapshot-agent-status-read` | Snapshot agent status read: agents.list page, worktree match, host-error | current | 2026-11-09 | [[snapshot-agent-state]], [[paseo-agent-state]], [[snapshot-rpc]], [[host-adapter-boundary]], [[snapshot-contract]] | `docs/technical/decisions/snapshot-agent-status-read.md` |

- `features/phase-0/host-panel-desktop.feature` — #10 Paseo host spike: empty panel renders on desktop (S1)
- `features/phase-0/host-agent-state.feature` — #26 Paseo host spike: daemon reads a running agent's state (S1)
- `features/phase-0/host-agent-message.feature` — #27 Paseo host spike: daemon delivers a message to a running agent (S1)
- `features/phase-0/host-panel-mobile.feature` — #31 Paseo host spike: empty panel renders on mobile (S1)

## T4

| ID | Title | Status | Updated | Links | Path |
|---|---|---|---|---|---|
| `ci-pull-request-posture` | CI posture on pull requests (`ci`, `bdd`) | current | 2026-10-26 | [[workspace-layout-core-boundary]] | `docs/technical/decisions/ci-pull-request-posture.md` |
| `host-adapter-boundary` | Host-adapter boundary between core and each host (plan.md Q7) | current | 2026-11-02 | [[workspace-layout-core-boundary]], [[paseo-api-version]], [[paseo-agent-state]], [[paseo-messaging]], [[capture-events]], [[scope-origin]] | `docs/technical/decisions/host-adapter-boundary.md` |
| `workspace-layout-core-boundary` | Workspace layout and the core import boundary | current | 2026-11-02 | [[capture-events]] | `docs/technical/decisions/workspace-layout-core-boundary.md` |
| `follow-issue-run` | Follow-issue run: Paseo launch, per-fact verdicts, evidence | current | 2026-11-09 | [[real-issue-run]], [[paseo-agent-state]], [[snapshot-agent-status-read]], [[snapshot-agent-state]], [[panel-agent-state]], [[paseo-api-version]] | `docs/technical/paseo/follow-issue-run.md` |

- `features/phase-2/follow-issue.feature` — #22 Follow an issue end to end, run by hand (`@manual`): a real issue is followed from the panel only, with the current step and its time, every decision and the agent state visible (S1)

## T5

| ID | Title | Status | Updated | Links | Path |
|---|---|---|---|---|---|
| `decisions-jsonl-schema` | Frozen versioned decisions.jsonl schema: fields, enums, line framing, error shape | current | 2026-10-27 | [[workspace-layout-core-boundary]], [[host-adapter-boundary]], [[decisions-serializer-semantics]] | `docs/technical/decisions/decisions-jsonl-schema.md` |
| `decisions-serializer-semantics` | Serializer emitted-bytes semantics: read-back validated, never throws, one line | current | 2026-10-27 | [[decisions-jsonl-schema]], [[host-adapter-boundary]] | `docs/technical/decisions/decisions-serializer-semantics.md` |

## Functional nodes (owner: pm)

| ID | Title | Status | Updated | Links | Path |
|---|---|---|---|---|---|
| `feature-catalog` | Capabilities: contracts, snapshot, decisions, facts, capture, agent state | current | 2026-11-11 | `glossary`, `real-issue-run`, `verified-facts` | `docs/functional/features.md` |
| `glossary` | Ubiquitous language: run records, snapshot, facts, capture, contracts | current | 2026-11-11 | `feature-catalog`, `verified-facts` | `docs/functional/glossary.md` |

- `features/phase-0/plan-contract.feature` — #23 Frozen data contracts: plan.json schema (S1, S2)
- `features/phase-0/decisions-contract.feature` — #32 Frozen data contracts: decisions.jsonl schema and reader (S1, S2)
- `features/phase-1/plan-writer.feature` — #34 Plan writer: step start/finish written to .agent-flow/plan.json, outside targets refused (S1-S5)
- `features/phase-1/step-lifecycle.feature` — #33 Step lifecycle: a step goes todo, in progress, done; several can be in progress; a done step restarted is reworked as a new step; bad transitions refused (S1-S2, S4-S7, S9-S13)
- `features/phase-1/decision-append.feature` — #35 Decision append: a decision is added to decisions.jsonl under the step in progress of its role, invalid ones and outside targets refused (S1-S11)
- `features/phase-1/step-timing-claude-code.feature` — #14 Step timing captured automatically in Claude Code, parallel steps timed on their own, rework timed as its own step (S1, S3, S4)
- `features/phase-1/step-timing-opencode.feature` — #15 Step timing captured automatically in OpenCode, parallel steps timed on their own, rework timed as its own step (S1, S3, S4)
- `features/phase-1/decision-logging.feature` — #16 Decision logging: every role logs its decisions with step, role, title, why and confidence; roles in parallel each log under their own step; a reviewing role logs its verdict with its reason; OpenCode launcher checks AGENT_FLOW_HOME (S1-S9)
- `features/phase-1/plan-seeding.feature` — #78 Plan seeding: plan.json seeded by the operator, steps added as the agent creates them, both runtimes (S1-S5)
- `features/phase-1/launch-cache-confinement.feature` — #96 Launch cache confinement: operator-run hook and launchers write no transform cache to the shared temporary directory (S1)
- `features/phase-2/snapshot-steps.feature` — #38 Core snapshot: steps with time spent and current step (S1-S5)
- `features/phase-2/snapshot-decisions.feature` — #39 Core snapshot: decisions grouped by step, malformed line reported (S1-S3)
- `features/phase-2/agent-state-mapping.feature` — #40 Display state of the agent on the current step: running, stopped, unknown, no current agent (S1-S4)
- `features/phase-2/agent-state-rpc.feature` — #41 Agent state in the snapshot: running, host failure keeps the rest, stopped, other worktree ignored (S1-S4)
- `features/phase-2/time-spent.feature` — #19 Plan rail: time spent per step and the current step marked (S1-S3)
- `features/phase-2/decisions-per-step.feature` — #20 Step detail: only the selected step's decisions listed with their reasoning, a step without decision says so, a step over the cap shows the first decisions and one overflow marker (S1-S5)
- `features/phase-2/agent-state.feature` — #21 Agent state: the step in progress shows its agent and whether it is running or stopped, refreshed by polling (S1-S3)
- `features/phase-3/verified-facts-spike.feature` — #108 Verified facts spike, read against the decision record (`@manual`): each source's format, writer and location, attachment on a real run, unmatched report, separator, no-tools step, timebox result (S1-S6)
- `features/phase-3/facts-display.feature` — #113 Step detail: the selected step's verified and declared facts shown apart, each with its badge, its label as the snapshot carries it and its source, an unfinished step without facts shows nothing, a completed step that ran no tool says so (S1-S6)
- `features/phase-3/snapshot-facts.feature` — #109 Core snapshot: facts per step, one declared fact per decision, empty list when none, frozen step fields kept (S1-S5)
- `features/phase-3/test-report-fact.feature` — #110 Test report as a verified fact: a vitest or cucumber-js report becomes a fact on its step with passed out of total, an unmatched step, a malformed or oversize report adds an error and no fact, a vitest run failed outside its tests is not shown as all passed (S1-S7); decision record [[verified-facts]]
- `features/phase-3/mutation-report-fact.feature` — #111 Mutation report as a verified fact: a Stryker report becomes a fact on its step with the mutation score truncated and the surviving mutants, a survivor never reads 100.00, thresholds change nothing, an unmatched step, a malformed, oversize or unscorable report adds an error and no fact (S1-S8); decision record [[verified-facts]]
- `features/phase-3/fact-capture.feature` — #125 Capture of verified facts: the sixth contract file `verified-facts.jsonl` is accepted by the contract check and any other unknown name is still refused, and a line carrying a failure text is refused by its key without echoing the text (S9-S10); #128 Vitest capture: a vitest run leaves one fact on its step, in run order, attached by role or to the only step in progress (S1, S2, S4), a red run keeps counts only (S7), a run that leaves no fact (a report not written by the run, a non-vitest or unended run, an overlap, an unregistered start, a cucumber-shaped report) (S5, S6, S16-S18), #129 a run with no matching step, whether several steps or none are in progress, leaves an unattached line (S3), a link leaves no line (S8), an over-size append is refused whole (S14), no plan leaves nothing (S15), each line is kept in the host record (S19); #131 cucumber-js and Stryker capture: a cucumber-js or Stryker run of its grammar leaves one fact with its own counts (S1, cucumber-js and Stryker rows), an over-bound report leaves no fact (S11); decision record [[verified-facts]]
- `features/phase-3/ci-fact.feature` — #114 CI status as a verified fact: a CI status of the head commit becomes one issue-level fact (source gh, head commit, passed, failed or pending), never attached to a step, no status gives no fact and no error, an unusable or oversize status adds an error and no fact (S1-S6); decision record [[verified-facts]]
- `features/phase-3/ci-status-rpc.feature` — #115 CI status through gh: the daemon runs gh read-only from the worktree and hands the raw output to core, a gh failure (missing, error, timeout, over the bound) adds one `ci-status` error and leaves the rest intact, the gh arguments are fixed and never built from agent-written text (S1-S4); decision record [[verified-facts]]
- `features/phase-3/report-feed.feature` — #112 Verified facts in the snapshot: the daemon reads the worktree's `verified-facts.jsonl` and hands its text to core, the snapshot carries the verified fact on its step, a missing fact file is no error, an unreadable or symlinked one adds one error and leaves the rest intact, an over-bound one is refused whole at MAX_TEXT_LENGTH+1 bytes, an unattached line reaches the issue-level place (S1-S6); #128 (S7-S8): only a line the capture host recorded shows as verified, a hand-written line gives one error, and a hand-copied genuine line shows once; decision record [[verified-facts]] (S15)
- `features/phase-3/verified-facts-caps.feature` — #124 Caps on verified facts and reports: a step over the cap keeps its latest verified facts and counts the ones left out, each step capped on its own, reports over the build bound are not read, no reports leaves the snapshot unchanged but for the omitted count (S1-S6); decision record [[verified-facts]]
- `features/phase-3/tool-run-signal.feature` — #126 Tool-run signal and unattached facts: each step says whether a test or mutation run was given for it, a refused or over-bound report still counts, a run capture could not attach is listed at issue level apart from the steps, the latest 50 kept and the rest counted, a snapshot with no run and no entry unchanged but for the defaults (S1-S6); decision record [[verified-facts]]
- `features/phase-3/verified-facts-e2e.feature` — #116 Verified facts on a real issue, run by QA by hand (`@manual`): every completed step that ran a test or mutation tool shows at least one verified fact with its source, verified and declared facts are visibly apart, and a completed step that ran no tool says so (S1)
- `features/phase-4/queue-core.feature` — #176 Core queue: a request with no answer is in the queue with its type, text, step, role, options, blocking and waiting time (S1), oldest first with ties in file order and a request with no instant last (S2, S3), an answered request leaves the queue and the first answer wins (S4, S5), a bad line in either file is reported by its line (S6, S7), the queue carries the 50 oldest and counts the rest (S8), a missing requests file is an empty queue with no error, an unusable one is reported, an unreadable answers file keeps the requests listed (S9-S11); decision record [[queue-core]]
- `features/phase-4/queue-rpc.feature` — #178 Queue in the polled snapshot: the daemon reads the worktree's `requests.jsonl` and the snapshot carries its pending request with its fields and waiting time and no error (S1), an answered request leaves it (S2), it still carries the request when `plan.json` is not JSON, the plan error being the only one (S3), a requests file that is a directory, a link outside the worktree, a hard link or over the size bound is refused with one error and an empty queue (S4), and an answers file that cannot be read keeps the requests listed with one error (S5); decision record [[queue-snapshot]]
- `features/phase-4/request-capture.feature` — #175 Request capture: `agent-flow-request` appends one request line to `requests.jsonl` and keeps earlier lines byte for byte (S1), refuses an unsafe or over-bound target whole and a wrong argument count (S2-S4), refuses a line that fails the contract with its per-line error (S5), files a request under the step in progress of its role and refuses a wrong or missing step (S6-S8), refuses a duplicate id even when twelve writers race (S9, S10), and the rule's command, filled with hostile text, appends one blocking request in sh and bash on both runtimes while the rule tells the agent to end its turn with no polling (S11, S12); decision record [[request-capture]]
- `features/phase-4/answer-delivery.feature` — #177 Answer delivery: the daemon appends the human answer to the worktree's `responses.jsonl` through one confined writer before any wake is sent, and with no agent on the worktree replies answered with no send (S1), an unsafe target, an unknown workspace and a malformed answer (one over 64 KiB included) are refused with no write and no send (S2-S4), an idle agent on the worktree receives the fixed steer wake, only after the answer is saved (S5), and the answer is saved with no wake for an absent, invalid or unreadable request (S6), only the most recently updated agent on the worktree is woken (S7), an agent on another worktree only gets no wake (S8), an agent waiting on a permission gets no wake (S9), a rejected wake is not retried (S10), a failed agent listing sends nothing and replies answered (S11), and a request id made only of dots gets no wake (S12); decision record [[answer-delivery]]
- `features/phase-4/answer-request.feature` — #179 Answer a request, daemon side (T3, T4, T5): a host read that never settles (the agent listing, the agent's own read, the workspace lookup) does not hold the reply: the first two skip the wake and say it was not delivered (S25), the lookup is refused with nothing written (S26); an already answered request is refused with no write and no send (S14), two answers sent at the same moment save one and wake once (S15), a line that fails the contract is not an answer (S16); an answer of exactly 64 KiB characters is saved whatever its bytes (S9), a malformed answer (a line feed or carriage return anywhere, or no visible character) is refused with no write and no send (S10); the wake is started and never awaited, so a send the host never settles does not hold the reply (S19), an archived or closed agent is not woken and the reply says it was not delivered (S20, S21), an agent the host cannot read just before the send, or whose own read has no usable permission list, is not woken (S22, S24)
- `features/phase-4/to-decide-queue.feature` — #178 To decide queue in the panel: a pending request is listed with its text, type, step and waiting time (S1), the oldest first as the snapshot orders them (S2), an answered request is gone on the next poll (S3), more requests than the queue carries show "Requests not shown: N" (S4), a blocking request carries a "Blocking" marker while a non-blocking one carries none (S5), and a bad line of requests.jsonl shows its error row while the valid requests stay listed (S6); decision record [[queue-snapshot]]
