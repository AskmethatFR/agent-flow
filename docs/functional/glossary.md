---
id: "glossary"
type: "functional"
owner: "pm"
status: "current"
updated: "2026-12-19"
links:
  - "feature-catalog"
  - "verified-facts"
  - "active-issue-discovery"
  - "active-issue-attention"
answers:
  - "What does issue attention mean?"
  - "Which role ids can write a decision?"
  - "What does a decision record mean in the business?"
  - "What do request, request type, blocking, answer, scope and path entry mean?"
  - "What do pending request and waiting time mean?"
  - "What are a drift item, a proposed step and the answer record?"
  - "What do the kinds and confidence levels of a decision mean?"
  - "What do snapshot, time spent and current step mean?"
  - "What do step event and plan writer mean?"
  - "What are the decisions of a step?"
  - "What does contract check mean, and what is an unsafe layout?"
  - "What do current agent and display state mean?"
  - "What is a running agent selection?"
  - "What is the OpenCode launcher?"
  - "What is a fact, and what do a fact's origin, source and label mean?"
  - "What do declared fact, verified fact and unattached fact mean?"
  - "What do CI fact, head commit and issue-level fact mean, and what are the CI states?"
  - "What do active worktree, active issue snapshot and current workspace only mean?"
decided_in:
  - "#21"
  - "#83"
  - "#40"
  - "#32"
  - "#38"
  - "#24"
  - "#34"
  - "#39"
  - "#20"
  - "#16"
  - "#17"
  - "#109"
  - "#114"
  - "#176"
  - "#216"
  - "#219"
  - "#266"
  - "#267"
  - "#293"
---

# Glossary — ubiquitous language

> **One-liner**: The business meaning of the terms the contracts use, so that the code, the scenarios and the reports say the same thing.
> **Links**: [[feature-catalog]] — the capabilities these terms serve.

## Decision / Specification

| Term | Business meaning |
|---|---|
| **decision** | One record of a choice an agent role made during a run, with its step, its role, the reason it was made and how sure the role was. |
| **decisions.jsonl** | The log of decisions for a run: one JSON record per line, kept under `.agent-flow/`. |
| **step** | The workflow step during which a record was written. |
| **role** | The agent role that wrote a record, named by its id: `pm`, `architect`, `dev-a`, `dev-b`, `qa` or `security`. |
| **kind** | What a record is about: `decision` (a choice made), `step_event` (something that happened in a step), `question` (something left open for someone to answer), `deviation` (a departure from the plan). |
| **confidence** | How sure the writing role is of a record: `high`, `medium` or `low`. |
| **rejected** | Optional: the alternatives that were considered and set aside. |
| **model** | Optional: the model that produced the record. |
| **plan step** | One step of the run's plan: it is to do, in progress or done, and carries a start and an end once it has them. Distinct from **step** above, which tags a record. |
| **snapshot** | The view of a run's plan computed once by core: every plan step with its time spent and its decisions, and the current step. Consumers display it and never recompute it. |
| **step decisions** | The records of `decisions.jsonl` whose step is that plan step, in log order; none when no record names it. In the snapshot every record counts, whatever its kind, and the step detail shows each of them as a decision (see Open questions). A record naming a step absent from the plan belongs to no step and is reported. |
| **time spent** | How long a plan step has taken: in progress, up to now; done, from start to end; to do, none. Also none whenever a timestamp cannot be trusted. Rounded down to the minute. |
| **current step** | The in-progress plan step that started last (first in plan order on a tie); none when nothing is in progress. |
| **current agent** | The agent working on the current step, shown on the plan rail under that step as its role and, on its own line, its display state. None, and nothing shown, when no agent runs on the worktree, no step is in progress, or the plan is unusable. |
| **display state** | How the panel shows an agent: `running`, `stopped` (an idle or errored host agent) or `unknown`. Core derives it from the host's raw status; the panel never maps it, and it follows the panel's polling. |
| **running agent selection** | The panel's in-memory choice of one eligible running agent, kept separately from the current workspace's plan. An accepted choice replaces it and a refused choice preserves it; clearing it or changing the panel workspace forgets it and closes any detail opened for the previously selected agent. |
| **step event** | The start or the finish of a plan step at a given time, as seen by capture. Not the `step_event` kind of a decision record, which is a log entry. |
| **plan writer** | The part of capture that applies a step event to a worktree's plan and stores the result in that worktree's `.agent-flow/plan.json`, and nowhere else. It never creates a first plan and never keeps a plan that fails its contract. |
| **request** | One record, in `requests.jsonl`, of something a role needs from outside the plan: a question, an added step, or work found out of scope or out of spec. Has an id, a request type and a blocking flag. |
| **request type** | What a request asks: `question` (something to answer), `added_step` (a step the plan lacks), `out_of_scope` (work beyond the scope), `out_of_spec` (work the spec does not cover). |
| **blocking** | Flag on a request: the work cannot go on until it is settled. |
| **request id** | The identifier of a request: bounded in length and unique within its file. Answers refer to it. |
| **answer** | One record, in `responses.jsonl`, replying to a request by its request id. A request id may collect several answers; none replaces another. |
| **pending request** | A request with no valid answer in `responses.jsonl`. The first valid answer settles it; a later answer, an answer to no request or a line that breaks the answer contract changes nothing. Pending requests form the To decide queue. |
| **drift item** | An entry of the To decide queue that core computes on every poll instead of an agent raising it: today, a step the agent proposed after the plan started (type `added_step`). It is never written to `requests.jsonl`. Its origin is `detected`; a request's origin is `request`. It offers Approve and Reject. |
| **proposed step** | A plan step the agent added after the plan started, marked `proposed` in the plan, as opposed to a `planned` step seeded with the plan. Each one is listed as a drift item. |
| **answer record** | The daemon's own copy of each drift item answer sent from the panel, kept outside the worktree in the worktree's host state folder (`answers.jsonl`). A drift item leaves the queue only once the answer record holds its id; a line of `responses.jsonl` neither clears it nor blocks its answer. |
| **waiting time** | How long a pending request has waited: now minus the instant the request was raised, rounded down to the minute and shown as a label. None whenever that instant cannot be trusted (not an instant, or later than now). |
| **issue binding** | The issue a worktree is bound to, written once by the first accepted plan seed in the worktree's host state folder, outside the worktree (`issue-binding`). The scope writer reads the issue from it only. It never moves: a seed of another issue is refused, and a reused worktree keeps its first binding until the operator deletes it by hand. |
| **scope run** | One record, in the worktree's host state folder (`scope-runs.jsonl`), of an accepted scope writer run: when, the invoker the host observed (`pm` or `main`), the recorded base, the target ref and the scope text. |
| **recorded base** | The commit HEAD was at on the first scope run of a worktree; later runs keep it. An ancestry anchor only: the diff starts from the merge-base with the target ref. |
| **target ref** | The remote-tracking ref of the pull request's base branch (`origin/main`), or of the default branch while no pull request exists; never the local `main`. |
| **scope** | What a run is expected to touch: the issue it derives from and a list of repo-relative paths, kept in `scope.json`. |
| **contract check** | The read-only verification of one worktree: does every file under its `.agent-flow/` honour its frozen contract. It reports the files it checked, or the file (and, for `decisions.jsonl`, the line) that broke its contract; it never changes anything. |
| **unsafe layout** | A shape of `.agent-flow/` the contract check refuses instead of reading: a contract file that is a symlink, a file whose name is not a contract, a leftover temporary file, or no `.agent-flow/` at all. |
| **OpenCode launcher** | The wrapper, `rules/opencode/agent-flow-opencode`, through which OpenCode users start OpenCode. It checks `AGENT_FLOW_HOME` before OpenCode starts: unless it names this checkout, it refuses with one line on stderr and OpenCode does not start. |
| **path entry** | One element of a scope's paths. Safe means repo-relative and specific; an entry that is absolute, climbs out of the repository, matches everything or looks like a command is unsafe and refused. |
| **active worktree** | A host worktree of the current project whose host status is not `done` and whose accepted plan has at least one step not done. Active-issue discovery lists active worktrees only, up to twenty. |
| **active issue snapshot** | The file-only snapshot core builds for an active worktree during discovery: the same snapshot shape, computed from the worktree's files and host-state records with no host agent, CI or git read. |
| **current workspace only** | The scope of an active-issue discovery reply when the host refused to enumerate the project's worktrees: the reply carries only the current workspace's snapshot, not the other worktrees of its project. Distinct from the `current-project` scope, which says the enumeration succeeded even when no worktree is active. |
| **issue attention** | The state core derives for one active issue from its host status and its active issue snapshot: `waiting_on_you` for a `needs_input` host or a visible pending blocking request, `looping` for a looping step, `progressing` otherwise, and `unknown` when evidence is missing, unreadable or truncated (a failed host status, any snapshot error, unreadable requests or omitted pending requests). `unknown` takes precedence over `waiting_on_you`, which takes precedence over `looping`. |

### Facts

| Term | Business meaning |
|---|---|
| **fact** | One piece of evidence attached to a plan step in the snapshot, so that the panel and the daemon read it and compute nothing. It has an origin, a source and a label; every step carries its facts as a list, empty when it has none. |
| **fact origin** | Where a fact comes from: `declared` (a role wrote it down) or `verified` (a tool run produced it). Distinct from the plan step's own `origin`, which says whether the step was planned or proposed. |
| **declared fact** | A fact a role wrote down: one per decision kept for that step, labelled with the decision's title and sourced to the decisions file. Every logged decision of the step becomes one, whatever its kind. |
| **verified fact** | A fact a tool run produced: read from the run's report rather than taken from a role's word, and sourced to the tool that ran. It means the capture host observed the run; it is not proof against a forged report. |
| **unattached fact** | A fact whose run cannot be tied to a plan step. It is kept and reported apart from the steps, never dropped and never pushed onto the current step. A declared record naming a step absent from the plan is not an unattached fact: it belongs to no step and is reported as an error. |
| **issue-level fact** | A fact that covers the issue's work as a whole, not one plan step, so it belongs to no step and is shown apart from the steps. It differs from an unattached fact: it is never attached by nature, whereas an unattached fact is one that should have been tied to a step and could not be. The CI fact is the one issue-level fact. |
| **head commit** | The latest commit of the issue's pull request, identified by its commit id. The CI fact states which head commit it covers, so a status for another head commit is another fact. |
| **CI fact** | The issue-level verified fact for the CI status of one head commit, with source `gh` and one state. `failed`: any check concluded as failure, timed out, cancelled, action required, startup failure or stale. Otherwise `pending`: any check not finished. Otherwise `passed`: every check finished as success, neutral or skipped. The check names and links are not part of it. |
| **fact source** | Where a fact comes from: the decisions file for a declared fact, the tool that ran for a verified fact. It is what separates verified from declared, not a field of the decisions log. |
| **fact label** | The short text identifying a fact; for a declared fact, the title of the decision behind it. |
| **fact age** | How long before the snapshot the tool behind a step's verified fact ran, from the time the capture host recorded, never negative. A declared fact has none. |

## Consequences / Constraints

- **MUST**: a term keeps this meaning in every scenario, report and code path
  that uses it.
- **MUST NOT**: a row here carry UI copy; user-facing strings live in the
  `.feature` files and the code.

## Open questions / Gaps

- [ ] The exact boundary between `decision` and `step_event` is not yet stated
  by a scenario; the definitions above are the working reading. The snapshot
  attaches every kind to its step and the step detail distinguishes their tags,
  which does not settle the boundary. Kept open.
- [ ] The snapshot carries declared facts per step and, since #114, the CI fact
  as an issue-level verified fact. The list of unattached facts (#112) does not
  exist, and no panel displays the CI fact yet. The terms above are settled
  (`docs/technical/decisions/verified-facts.md`); the behaviour of the unattached
  fact is not observable yet.
