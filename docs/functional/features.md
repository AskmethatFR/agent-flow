---
id: "feature-catalog"
type: "functional"
owner: "pm"
status: "current"
updated: "2026-12-24"
links:
  - "glossary"
  - "real-issue-run"
  - "verified-facts"
  - "queue-core"
  - "request-capture"
  - "answer-delivery"
  - "answer-request"
  - "drift-items"
  - "active-issue-discovery"
  - "running-agent-selection"
  - "standalone-active-issue-discovery"
answers:
  - "Which roles log decisions, in which runtimes, and what does each logged line carry?"
  - "Which data contracts under .agent-flow/ are frozen and validated?"
  - "What request types exist, and what makes a request or its id invalid?"
  - "May a request id be answered more than once?"
  - "Which scope.json path entries are refused?"
  - "What does core do with a decisions.jsonl file?"
  - "Which feature file pins the decisions.jsonl contract?"
  - "How is the time spent on a plan step computed and rounded?"
  - "Which step is the current step, and when is there none?"
  - "What does the snapshot give for an invalid or missing plan?"
  - "When capture records a step start or finish, what is written, where, and what is refused?"
  - "How are decisions attached to plan steps in the snapshot, and what happens to a bad or orphan record?"
  - "What does the step detail show when a plan step is selected, and which records does it list?"
  - "How does anyone check that every file under .agent-flow honours its contract, and what does the check report?"
  - "Which layouts of .agent-flow does the contract check refuse?"
  - "When is Phase 1 accepted on a real issue, and who runs that acceptance?"
  - "Which host statuses display as running, stopped or unknown, and when is there no current agent?"
  - "What does the snapshot give when the host agent state cannot be read?"
  - "What does the plan rail show for the agent on the current step, and does it refresh?"
  - "What does the OpenCode launcher do when AGENT_FLOW_HOME does not name this checkout?"
  - "What does each snapshot step carry as facts, and what does a fact's origin, source and label mean?"
  - "What CI fact does the snapshot give for the head commit, when is it passed, failed or pending, and why is it on no step?"
  - "How does a role raise a blocking request, what is refused, and what does the role do after the command succeeds?"
  - "Which requests are in the To decide queue, in which order, and what happens when requests.jsonl or responses.jsonl is missing or unusable?"
  - "Where is a human answer saved, and what is the waiting agent sent?"
  - "How does a human answer a request from the panel, and what does the panel say once it is sent?"
  - "What does the panel's To decide section show for each pending request, and when does it read Nothing to decide?"
  - "When is a proposed step listed to decide, and what does its item offer?"
  - "Which steps does the plan rail mark Proposed?"
  - "Which worktrees are discovered as active issues, and what does the reply say about its scope?"
  - "How does standalone Agent Flow discover current-project active issues without Paseo?"
  - "Which running agents can the operator pick, and which choices are refused?"
decided_in:
  - "#21"
  - "#41"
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
  - "#175"
  - "#177"
  - "#216"
  - "#217"
  - "#218"
  - "#266"
  - "#291"
  - "#294"
---

# Feature catalog

> **One-liner**: The user-observable capabilities of the project, each with its behaviour and the scenarios that settle its acceptance.
> **Links**: [[glossary]] — the terms used below.

## Context

Every file the team writes under `.agent-flow/` is a contract between the roles
and the daemon. A contract is frozen when `core` can validate it against a
versioned schema, so a malformed record is reported instead of silently read.
This catalog lists those contracts as capabilities. Progress (what landed, what
is planned) lives in the issue tracker, not here.

## Decision / Specification

### Capability: frozen data contracts under `.agent-flow/`

Every file under `.agent-flow/` is validated against a versioned schema.

| Contract | Behaviour | Acceptance | Feature file |
|---|---|---|---|
| `plan.json` | Validated against its versioned schema; a valid sample is accepted. | `plan-contract` S1, S2 | `features/phase-0/plan-contract.feature` |
| `decisions.jsonl` | One JSON record per line. Each record is validated; a valid file is accepted; a malformed line never hides the valid lines around it. | `decisions-contract` S1, S2 | `features/phase-0/decisions-contract.feature` |
| `requests.jsonl` | One request per line. Each request is validated; a valid file is accepted; a malformed line is reported by its line number and never hides the valid lines around it. | `request-contracts` S1, S2 | `features/phase-0/request-contracts.feature` |
| `responses.jsonl` | One answer per line, keyed by request id. A valid file is accepted; a malformed line is reported by its line number. | `request-contracts` S1, S2 | `features/phase-0/request-contracts.feature` |
| `scope.json` | The issue the work derives from plus the repo-relative paths it is expected to touch. A valid file is accepted; an unsafe path entry is rejected by the field `paths`. | `request-contracts` S1, S3 | `features/phase-0/request-contracts.feature` |
| `verified-facts.jsonl` | One line per observed tool run. Each line is validated; a valid file is accepted; a name that is not a contract file, such as `verified-facts.json`, is still refused; a line carrying a failure text is refused by its key, and the text is never echoed. A line shows as verified only when the capture host's record outside the worktree holds it (`docs/technical/decisions/verified-facts.md` S17). | `fact-capture` S1-S10, S14-S19; read into the snapshot by `report-feed` S1-S8 | `features/phase-3/fact-capture.feature`, `features/phase-3/report-feed.feature` |

### Capability: requests, answers and scope

| Contract | Rule | Outcome |
|---|---|---|
| `requests.jsonl` | Each [[glossary]] request has a type: `question`, `added_step`, `out_of_scope` or `out_of_spec`; any other type is refused. It carries a `blocking` flag. Its id is bounded in length and unique within the file. | A request that breaks a rule is refused with an error naming its line. |
| `responses.jsonl` | Each answer names the request id it answers. The same id may be answered more than once: the log only grows, and a later answer never replaces an earlier one. | Several answers for one id are all valid. |
| `scope.json` | A scope path is repo-relative. Refused: an absolute path, one containing `..`, one containing a backslash, a bare catch-all such as `**`, one starting with `!` or `:`, one containing a control character. | The refusal names the field `paths`. |

A bad line costs only itself in both logs: the valid lines around it stay readable.
Nothing here checks that an answer's request id exists in `requests.jsonl` (see
Out of scope).

### Capability: reading a decisions log

| Input | Behaviour | Output |
|---|---|---|
| A valid `decisions.jsonl` | Every line is a decision. | All decisions are returned; no error. |
| A file with malformed lines | Each bad line is skipped on its own. | The valid decisions are returned, plus one error per bad line naming its line number. |

A bad line costs only itself: the rest of the log stays readable.

### Capability: writing a decision

| Input | Behaviour | Output |
|---|---|---|
| A valid decision | Serialized. | Exactly one line in the log. |
| An invalid decision | Refused. | No line is written; an error is returned. |

**Acceptance status**: the serializer behaviour is pinned by unit tests only; no
scenario in `decisions-contract` covers it yet (see Open questions).

### Capability: snapshot of the plan steps

Core builds one [[glossary]] snapshot from a worktree's `plan.json`: every plan
step with its time spent, and which step is the current step. The panel and the
daemon only display it; neither recomputes it.

| Situation of a step | Time spent |
|---|---|
| In progress | Now minus its start. |
| Done | Its end minus its start. |
| To do | None. |
| Timestamp missing, unreadable, without a time-zone offset, or giving a negative duration | None. |

- **Labels round down** to the minute, in four shapes: under a minute, minutes
  only, whole hours, hours and minutes. Examples: `< 1 min`, `38 min`, `1 h`,
  `1 h 15 min`.
- **Current step**: the in-progress step that started last; on a tie, the first
  in plan order. There is none when nothing is in progress.
- **Invalid or missing plan**: errors are returned and no steps; each error names
  the step and the field at fault.

Acceptance: `snapshot-steps` S1-S5 (`features/phase-2/snapshot-steps.feature`).

### Capability: decisions grouped by step in the snapshot

The same [[glossary]] snapshot attaches every logged decision to its plan step,
so the panel only displays them. A decision carries its title, why, rejected
options, role and confidence.

| Situation | Behaviour | Outcome |
|---|---|---|
| Decisions logged for a plan step | Attached to that step, in log order. | The step lists only its own decisions. |
| A plan step with no decision | Nothing attached. | An empty list, never an absent one. |
| A malformed line in `decisions.jsonl` | Skipped on its own. | The valid decisions are present; one error names the line number. |
| A decision naming a step absent from the plan | Left out. | Reported as not being a step of `plan.json`; it appears under no step. |
| No `decisions.jsonl` | Normal, a run may have logged nothing yet. | No error; every step lists no decision. |

Every record of the log counts as a decision here, whatever its kind: the
snapshot does not filter by kind.

Acceptance: `snapshot-decisions` S1-S3 (`features/phase-2/snapshot-decisions.feature`).
Log order, the absent-step row, the missing-file row and the no-filter-by-kind
rule are pinned by unit tests only. The display of these decisions is the next
capability (#20).

### Capability: facts per step in the snapshot

Every [[glossary]] plan step in the snapshot carries its [[glossary]] facts, so
the panel and the daemon read them and compute nothing. A step with no fact
carries an empty list, never an absent one.

| Situation | Behaviour | Outcome |
|---|---|---|
| A step with decisions logged | One [[glossary]] declared fact per kept decision, in log order. | Each fact has origin `declared`, the decisions file as its [[glossary]] fact source and the decision's title as its [[glossary]] fact label. |
| A step with no decision | Nothing attached. | An empty fact list. |
| A malformed line in `decisions.jsonl` | Skipped on its own. | The valid decisions are still facts; one error names the line number. |
| A step that already carried decisions | The facts are added to it. | No frozen step field is removed, renamed or re-typed: `id`, `title`, `role`, `status`, `origin` and time spent stay as they were. |

- A step's declared facts follow its decisions exactly: the same order, and no
  fact for a decision the snapshot already counts as omitted.
- The facts a snapshot step carries are declared facts. A verified fact that is
  tied to a step by a tool report (#110, #111) has its own feature files and is
  not described in this catalog. The CI status is the one verified fact that
  belongs to no step: see the next capability. The list that will hold
  [[glossary]] unattached facts (#112) does not exist.
- A verified fact of a step carries its [[glossary]] fact age, shown beside its
  source in the step detail. The label is unchanged, and a declared fact shows no
  age.

Acceptance: `snapshot-facts` S1-S5 (`features/phase-3/snapshot-facts.feature`),
`verified-fact-age` S1, S3-S7 (`features/phase-9/verified-fact-age.feature`).

### Capability: the CI status of the head commit is an issue-level verified fact

Given the CI status of the issue's [[glossary]] head commit as text, the snapshot
carries one [[glossary]] CI fact for the issue, shown apart from the plan steps:
a check covers a commit, not a step, so it is never attached to a step. A status
that cannot be used adds an error, never a fact, and never removes another fact.

| Situation | Behaviour | Outcome |
|---|---|---|
| Every check of the head commit passed | One CI fact. | Origin `verified`, source `gh`, the head commit it covers and state `passed`. |
| A check concluded with a failure | One CI fact. | State `failed`, even when other checks are still running. |
| No check failed and a check is still running | One CI fact. | State `pending`. |
| A status for another head commit | Another fact. | Never merged into the first one. |
| A step with declared facts | Left as it was. | The step carries the same facts with and without a CI status; the CI fact carries no step. |
| No CI status given | Nothing added. | No CI fact and no error. |
| A status that cannot be used (not JSON, no head commit, no checks, a check whose state or outcome is unknown, a legacy status entry) | One error, fixed wording, the input never echoed. | No CI fact; every other fact stays. |
| A status over the size bound | Refused whole, before it is read. | A size error and no CI fact. |

- The state covers every check of the commit, not a chosen few, and the check
  names and links are not part of the fact. The meaning of each conclusion is in
  the [[glossary]] CI fact entry.
- Core only reads the text it is handed: reading the status from GitHub is the
  daemon's (#115), and the panel does not display the CI fact yet.

Acceptance: `ci-fact` S1-S6 (`features/phase-3/ci-fact.feature`); the technical
decision is in [[verified-facts]].

### Capability: a role raises a blocking request and stops

A role that cannot go on without a human answer appends one blocking request to
`requests.jsonl` with one command, then ends its turn. It never waits for the
answer. The same rule serves Claude Code and OpenCode.

| Situation | Behaviour | Outcome |
|---|---|---|
| A valid request | One line is appended with the step in progress for the role, `blocking` true and the time. | Earlier lines stay byte for byte. |
| The agent's text holds quotes, a newline, a shell expansion or a forged `blocking` or time | The text stays text; the command stamps `blocking` true and the time last. | One valid line, nothing executed. |
| A request that fails the frozen contract | Refused with the error of its line. | Nothing is written. |
| A step that is not the one in progress, or no step in progress | Refused. | Nothing is written; the role does not invent a step. |
| An id already in the file | Refused as not unique, even when several writers race. | Exactly one line is kept; the role picks another id and retries once. |
| A target outside `.agent-flow/` or over the size bound | Refused whole. | Nothing is written. |
| The command exits 0 | The role ends its turn. | No loop, no sleep, no check for an answer. |

Acceptance: `request-capture` S1-S12 (`features/phase-4/request-capture.feature`);
the technical decision is in [[request-capture]].

### Capability: the To decide queue in core

Given the text of `requests.jsonl` and of `responses.jsonl`, core lists the
[[glossary]] pending requests once, in the order a surface shows them, each with
its type, text, step, role, options, blocking flag and [[glossary]] waiting time.

| Situation | Behaviour | Outcome |
|---|---|---|
| A request with no answer | Listed. | Carries its fields and its waiting time. |
| Several pending requests | Oldest first, ties in file order. | One order, never re-sorted by a surface. |
| A request whose time is not an instant | Listed after the others, in file order. | No waiting time and no error. |
| A request answered once or several times | Leaves the queue. | The first answer settles it; no error. |
| More than 50 pending requests | The 50 oldest are listed. | The others are counted, not listed. |
| A bad line in either file | Skipped on its own. | The other lines stay readable; one error names the file and the line, never its text. |
| No `requests.jsonl` | Normal, a run may have raised nothing yet. | An empty queue and no error. |
| A `requests.jsonl` that cannot be read or is over the size bound | Not read. | An empty queue and one error on `requests.jsonl`. |
| No `responses.jsonl` | Normal. | Every request is pending; no error. |
| A `responses.jsonl` that cannot be read or is over the size bound | Not read. | Every request stays listed, plus one error on `responses.jsonl`. |
| The panel polls the snapshot of a worktree | The queue reaches the polled snapshot, also when `plan.json` is rejected. | The pending requests and their omitted count; the queue errors sit with the other snapshot errors. |

Acceptance: `queue-core` S1-S11 (`features/phase-4/queue-core.feature`) and
`queue-rpc` S1-S5 (`features/phase-4/queue-rpc.feature`); the technical
decisions are in [[queue-core]] and [[queue-snapshot]].

### Capability: a human answer is saved, then the waiting agent is woken

The daemon appends the human answer to the worktree's `responses.jsonl`, and only
then sends the idle agent on that worktree one fixed message that holds no answer.

| Situation | Behaviour | Outcome |
|---|---|---|
| An answer on a worktree with no agent | Appended to `responses.jsonl`. | Earlier lines stay byte for byte; no message is sent. |
| An answer on a worktree with an idle agent | Appended, then one steer message `agent-flow: a response to request <id> is available; read it from responses.jsonl` is sent. | The answer text is in the file only, never in the message. |
| An unsafe target, an unknown workspace or a malformed answer (an answer over 64 KiB included) | Refused. | Nothing is written and nothing is sent. |
| A request that is absent, fails the contract or cannot be read (a link, over the size bound) | The answer is appended. | No message is sent. |
| Several agents on the worktree | Only the most recently updated one is woken. | One message, to that agent. |
| An agent on another worktree only | The answer is appended. | No message is sent. |
| An agent waiting on a permission, or whose permissions are not a list | The answer is appended. | No message is sent, so no unanswered permission is denied. |
| A request whose id is made only of dots | The answer is appended. | No message is sent. |
| A message that cannot be sent | Not retried. | The answer stays saved; the reply is answered and names no host error; the agent reads it on its next wake. |
| A host that fails to list its agents | The answer is appended. | No message is sent; the reply is answered and names no host error. |

Acceptance: `answer-delivery` S1-S12 (`features/phase-4/answer-delivery.feature`);
the technical decision is in [[answer-delivery]].

### Capability: answer a request from the panel

Each request of the To decide queue has an answer field and a Send button. The
answer is sent exactly as typed; the daemon saves it, then wakes the idle agent.

| Situation | Behaviour | Outcome |
|---|---|---|
| An answer sent and a wake handed to the host | "Answer sent." shows under the request. | The answer is in `responses.jsonl` exactly as typed, padding, quotes and non-ASCII kept. |
| An answer saved with no wake (no agent, or one that cannot be woken) | "Answer saved. The agent was not woken." shows under the request, never "Answer sent." | The agent reads the answer on its next wake or poll. |
| A request with offered options | Each option shows under the request; a tap fills the answer field, and a typed answer replaces it. | The option is sent exactly as offered; a request without options offers the field only. |
| A refused answer, or a server that does not answer | One fixed message shows under the request: "The answer must be one line of text, at most 65536 characters.", "Agent Flow cannot read this workspace.", "The answer could not be saved. Try again later.", "This request has already been answered." or "The Agent Flow server did not answer. Try again." | The answer stays in its field and Send can be pressed again. |
| Send pressed again while the first send waits, or once it is answered | Nothing is sent. | The daemon receives one answer. |
| A typed answer when the panel polls, even after a poll that failed | The field keeps the typed text. | Nothing typed is lost. |
| A request that leaves the queue after its answer | "Last answer to: <request text>" and the reply message show after the rows. | The reply stays until the next Send or a workspace change. |

Acceptance: `answer-request` S1-S8, S11-S13, S17, S18, S23, S27-S29 (`features/phase-4/answer-request.feature`);
the technical decision is in [[answer-request]].

### Capability: the To decide queue in the panel

The panel lists the pending requests of the snapshot in a "To decide" section above
the plan, so a reviewer sees what the agents wait on. The panel only displays what
the snapshot carries; it sorts and computes nothing.

| Situation | Behaviour | Outcome |
|---|---|---|
| A pending request | Listed with its text, type, step id and waiting time. | The reviewer sees what is asked, of which step, for how long. |
| Several pending requests | Shown in the order the snapshot gives, oldest first. | The panel never re-sorts. |
| A request with no waiting time | Listed without a waiting line. | No invented time. |
| A blocking request | Its row ends with a "Blocking" marker in the warning colour. | The marker is text, so it does not rely on colour alone. |
| A non-blocking request | Its row carries no "Blocking" marker. | The reviewer sees which requests hold the run. |
| More pending requests than the snapshot carries | The section ends with "Requests not shown: N", N as the snapshot gives it. | The reviewer knows requests exist beyond the list. |
| A request answered | Gone on the next poll. | The queue follows the answers file. |
| A line of requests.jsonl that is not JSON | Its error row shows under "Snapshot errors" as "requests.jsonl · <line> · is not valid JSON"; the valid requests around it stay listed. | A bad line never hides the requests around it. |
| No pending request, or no requests.jsonl | The section reads "Nothing to decide." | An explicit statement, never a blank area. |
| requests.jsonl refused whole (too large, a link, unreadable) | The section reads "Requests cannot be read" instead of "Nothing to decide."; a flag of the snapshot says so, the panel does not guess from the error rows. | An unreadable queue never looks like an empty one. |

Acceptance: `to-decide-queue` S1-S9 (`features/phase-4/to-decide-queue.feature`).

### Capability: a proposed step is listed to decide

A step the agent adds after the plan started is a [[glossary]] drift item: core
lists it in the To decide queue on every poll, and nothing is written to
`requests.jsonl`.

| Situation | Behaviour | Outcome |
|---|---|---|
| A step proposed after the plan started | Listed after the pending requests as "Detected: <step title>", type `added_step`, its step id, with the options Approve and Reject and no Blocking marker. | The reviewer decides on a step the plan did not hold. |
| Every step seeded with the plan | Nothing listed. | A normal run gives no drift item. |
| More requests and items than the queue carries | The queue keeps 50; the rest count in "Requests not shown: N". | The bound holds whatever the plan size. |
| A proposed step whose id is over 1024 bytes or not well-formed Unicode | Not listed; one error on `plan.json` names its index. | The drift stays visible as an error. |
| A request in `requests.jsonl` whose id starts with `drift:` | Listed nowhere; one error names its line, never its id. | An agent request cannot take a drift item's id or its answer. |
| `requests.jsonl` cannot be read while drift items are listed | "Requests cannot be read" shows above the items. | A drift item never hides that the requests were refused. |
| A done step restarted into its rework step ("Add the parser (rework 1)") | Nothing listed; the plan shows both steps. | A rework is part of the plan, not drift. |
| A proposed step whose title is in the operator's standard steps file (`~/.config/agent-flow/standard-steps.json`, `{"titles": [...]}`) | Nothing listed for it. | The team's standard process steps count as planned. |
| No standard steps file | Every proposed step is listed, no error. | A missing file hides nothing. |
| The standard steps file cannot be read, is over 1 MiB, or is not `{"titles": [strings]}` | Every proposed step is listed; one error on `standard-steps.json`. | A broken file never hides a step. |
| A step whose origin is `proposed`, on the plan rail (#218) | Its row carries the mark "Proposed", next to "Current" when it is the current step; a planned step carries no mark. | The reviewer sees on the plan itself which steps the agent added. |
| An answer sent from the panel to a drift item (S1) | The line goes to `responses.jsonl`, then to the daemon's [[glossary]] answer record, outside the worktree; the next poll no longer lists the item. | The agent reads the answer; the item is settled by the reviewer only. |
| A line with a drift item's id written by hand to `responses.jsonl` (S2) | The item stays listed. | An agent cannot approve its own drift. |
| A drift item answered by hand, then answered from the panel (S3) | The panel's answer is taken ("answered") and recorded; the item leaves the queue. | A stray line never blocks the reviewer. |
| A drift item the answer record already holds | A second answer is refused "This request has already been answered."; nothing is written. | One answer settles an item. |
| A drift answer over 1024 characters, or one naming no item the worktree lists now | Refused `invalid-answer`; nothing is written. | The answer record stays small and holds only listed items. |
| The answer record cannot be read or is over 1 MiB | Every drift item stays listed; one error on `answer-record`. | An item is never cleared without a readable record. |

Acceptance: `proposed-step-drift` S1-S5 (`features/phase-5/proposed-step-drift.feature`) and
`drift-approval` S1-S4 (`features/phase-5/drift-approval.feature`);
the technical decisions are in [[drift-items]] and [[drift-approval]].

### Capability: the scope writer writes scope.json from the bound issue

`agent-flow-scope` reads the "## Touches" section of the issue the worktree is
bound to ([[glossary]] issue binding) and writes `scope.json`.

| Situation | Behaviour | Outcome |
|---|---|---|
| A worktree bound to an issue whose Touches lists backticked paths (S1) | `scope.json` holds those paths; the writer replies "written". | The run's expected boundary is recorded from the issue. |
| A Touches entry that is absolute, climbs out with `..`, is empty, is a bare `**`, or is not a backticked path (S2) | Refused; `scope.json` is not written. | A bad entry never widens or hides the scope. |
| An issue with no Touches section (S3) | Refused; `scope.json` is not written. | A run without a declared boundary is visible. |
| A worktree with no issue binding (S4) | Refused on `issue-binding`; `scope.json` is not written. | The issue never comes from an argument an agent could pass. |
| A pm session or the main session runs the writer in Claude Code (S5, S8, S10) | The hook allows it and marks the invoker; the run is recorded outside the worktree with the invoker, the recorded base, the target ref (`origin/<PR base>`), the time and the scope text. | Who set the scope, and from which commit, is on record where no agent writes. |
| A second run on a worktree that moved on (S9) | A second run is recorded; the recorded base stays the first run's commit. | A rebase or a later commit never moves the ancestry anchor. |
| A plan seed of another issue on a bound worktree | Refused "bound to another issue", exit 3; nothing is written. | The plan and the scope always name the same issue. |

Acceptance: `scope-writer` S1-S10 (`features/phase-5/scope-writer.feature`).
The technical decisions are in [[scope-origin]] and [[scope-runs]].

### Capability: discover the active issues of the current project

The daemon answers an active-issue discovery request for a workspace with the
[[glossary]] active worktrees of its project, each with its [[glossary]] active
issue snapshot, and says whether the answer covers the whole project or only the
current workspace.

| Situation | Behaviour | Outcome |
|---|---|---|
| An active worktree in the current project | Listed with its snapshot. | The entry carries the workspace id and the snapshot. |
| A worktree in another project, marked done by the host, without a plan, with every plan step done, or with an unreadable plan | Omitted. | Only active worktrees of the current project are listed. |
| More than twenty active worktrees | Twenty are kept. | The active worktrees past the cap are reported as omitted active issues. |
| A host descriptor carrying a workspace path or repository URL | Projected to the workspace id and snapshot only. | The reply discloses neither path nor repository URL. |
| A successful enumeration | The reply carries the `current-project` scope. | An empty result is still a project-wide answer. |
| The host refuses to enumerate the project's worktrees | The current workspace's snapshot is returned alone, labelled for the UI, with the `current-workspace-only` scope; with no readable current snapshot the reply is empty and keeps that scope. | A refusal never looks like an empty project. |

Acceptance: `active-issue-discovery` S1-S4 (`features/phase-6/active-issue-discovery.feature`);
the technical decision is in [[active-issue-discovery]].

### Capability: discover active issues outside Paseo

The standalone host adapter discovers the current project's active issues from local
worktree descriptors, using the same core active rule and attention and the same
file-only snapshot contracts as the Paseo host, and lists only their safe labels.

| Situation | Behaviour | Outcome |
|---|---|---|
| Two active issues in the current project | Their titles and attention states are listed. | The operator sees the current project's active issues outside Paseo. |
| A descriptor carrying a workspace path or repository URL | The descriptor is projected before any read. | The reply discloses neither the path nor the repository URL. |
| A descriptor of another project or a completed issue | Skipped before any worktree read. | Only current-project active issues are listed. |

Acceptance: `standalone-active-issues` S1
(`features/phase-7/standalone-active-issues.feature`, #294);
the technical decision is in [[standalone-active-issue-discovery]].

### Capability: attention state of an active issue

Every active issue carries an [[glossary]] issue attention computed in core from its
host status, its active issue snapshot and its steps; the panel displays it without
recomputing anything.

| Situation | Behaviour | Outcome |
|---|---|---|
| A failed host status, a snapshot error, unreadable requests, or omitted pending requests | Attention is `unknown`. | Missing, unreadable or truncated evidence is never read as progress. |
| A host status `needs_input` or a visible pending blocking request | Attention is `waiting_on_you`. | Waiting on the human comes before any loop. |
| No blocking input and at least one looping step | Attention is `looping`. | A repeated failure is surfaced when the issue is not waiting on the human. |
| None of the above | Attention is `progressing`. | A readable running issue reads as progressing. |

Unknown evidence keeps precedence over waiting on you and looping, so a hidden
blocking request or a stopped host never disappears behind a visible subset.

Acceptance: `issue-attention` S1 (`features/phase-6/issue-attention.feature`, #275),
S4 (`features/phase-6/issue-attention.feature`, #276);
the technical decision is in [[active-issue-attention]].

### Capability: keep the active issue strip current without reopening the panel

The active issue strip polls every two seconds so attention and presence stay
current. A discovery round that exceeds the bound or omits an active issue expires
polling until a host workspace change triggers one push refresh.

| Situation | Behaviour | Outcome |
|---|---|---|
| A discovery round completes within two seconds with no omitted active issue | The next two-second poll is scheduled. | Attention and presence stay current without reopening the panel. |
| A discovery round exceeds two seconds or omits an active issue | Polling expires until the workspace changes. | A slow or incomplete round is not repeated on a timer. |
| A workspace change arrives while polling is expired | One push refresh runs now. | The strip receives fresh active issues without reopening the panel. |
| A push refresh reports every plan step of an issue done | The issue is omitted from the refreshed strip. | The strip no longer lists that expired issue. |

Acceptance: `active-issue-live-refresh` S1-S4
(`features/phase-6/active-issue-live-refresh.feature`, #282, #283, #284);
the technical decision is in [[active-issue-live-refresh]].

### Capability: choose a running agent without a plan

The operator explicitly picks a running agent of the current project on a worktree with no
plan; the panel shows the selected agent and its state, and refuses any ineligible or
unknown choice without changing the current selection. Pressing the selected row opens that
worktree's detail, whose snapshot stays current through polling. Another accepted choice
replaces the selection and closes the previous agent's open detail; a refused choice changes
neither. Clearing the selection or changing the panel workspace forgets it and closes any
detail opened for the previously selected agent.

| Situation | Behaviour | Outcome |
|---|---|---|
| A current-project plan-less worktree with a running or initializing host agent | Offered with the workspace title, else its name, else `Unnamed workspace`, over the workspace id, and selectable. | The panel shows it selected with state `running`. |
| The operator presses the selected plan-less row | The panel opens that worktree's detail. | The detail shows the selected worktree's snapshot and polls it for changes. |
| The operator chooses another eligible running agent | The accepted choice replaces the selection and closes the previous agent's detail. | Only the newly chosen agent is selected. |
| The operator clears the selection, or the panel workspace changes | The panel forgets the selection and closes its open detail. | No selected agent or agent worktree detail carries over. |
| A worktree whose plan is accepted, an idle or closed host agent, or a worktree of another project | Refused. | The current selection and its detail stay as they were. |
| An unknown worktree, or a choice whose root cannot be resolved | Refused. | The current selection and its detail stay as they were. |

Acceptance: `running-agent-picker` S1-S4 (`features/phase-6/running-agent-picker.feature`, #291, #292, #293);
the technical decision is in [[running-agent-selection]].

### Capability: the step detail lists the decisions of the selected step

Selecting a plan step in the panel shows that step's [[glossary]] step decisions,
so a reviewer sees why the step went the way it did. The panel only displays what
the snapshot attached; it groups and filters nothing.

| Situation | Behaviour | Outcome |
|---|---|---|
| Decisions exist for several steps | Only the selected step's decisions are listed. | Decisions of other steps never appear. |
| A decision is shown | Its title, why, rejected options, role and confidence are displayed, with a kind tag beside the role. When the host gives its offset from UTC at the entry's instant, its local `HH:MM` time appears before the tag. | The reasoning, the entry's kind and when it was logged are readable without opening the log. |
| A decision shows no time | An unreadable logged instant, an invalid offset or no host offset from UTC shows no time text; the entry keeps its title. | No time is shown rather than a wrong one. |
| The selected step has no decision | The detail says no decision was logged for it. | An explicit statement, never a blank area. |

Every record of the step keeps its `kind` and its local time in the snapshot. The
panel gives each kind its own label and tag styling, places the logging role next
to that tag, and shows the time before the tag when the snapshot carries one.

Acceptance: `decisions-per-step` S1-S5 (`features/phase-2/decisions-per-step.feature`),
`decision-journal` S1-S6 (`features/phase-9/decision-journal.feature`).

### Capability: display state of the agent on the current step

Core maps the host's raw agent status to a [[glossary]] display state, and the
panel shows the [[glossary]] current agent on the current step without mapping
anything itself.

| Host status | Display state |
|---|---|
| `running`, `initializing` | `running` |
| `idle`, `error`, `closed` | `stopped` |
| Any other status | `unknown`; never a failure |

- **Current agent**: the snapshot carries its role (the role of the current
  step) and its display state. It is absent when no agent runs on the
  worktree, no step is in progress, or the plan is unusable.
- The daemon asks the host which agent works on the worktree and passes the raw
  status to core, which maps it. An agent working on another worktree is never
  reported.
- When the host cannot be read, or refuses, the snapshot keeps all its other
  data and gains exactly one error labelled `agent-state`.
- Known limit: only the 100 most recently updated host agents are considered.

**On the plan rail** (#21), the current step shows two lines after its
`Current` marker: `Agent: <role>`, then on its own line the display state
(`running`, `stopped` or `unknown`). A stopped agent (an idle or errored host
agent) stays visible as `stopped`. When there is no current agent, nothing is
shown for it. The state follows the panel's 2-second polling: an agent that
stops is shown as `stopped` without reopening the panel. The panel only
displays what the daemon and core computed; the role text is cleaned like a
step role.

Acceptance: `agent-state-mapping` S1-S4 (`features/phase-2/agent-state-mapping.feature`);
`agent-state-rpc` S1-S4 (`features/phase-2/agent-state-rpc.feature`);
`agent-state` S1-S3, the panel display (`features/phase-2/agent-state.feature`).

### Capability: recording a step start or finish in the plan

Capture applies a [[glossary]] step event (the start or the finish of a plan
step, at a given time) to a worktree's plan, and the [[glossary]] plan writer
stores the result in `<worktree>/.agent-flow/plan.json`. It serves both runtimes.

| Situation | Behaviour | Outcome |
|---|---|---|
| Start of a to-do step | The step becomes in progress since the event time. | The updated plan is written. |
| Finish of an in-progress step | The step becomes done with the event time as its end. | The updated plan is written. |
| The write itself fails | Nothing is replaced. | The previous plan stays intact. |
| The event does not fit the plan or the plan breaks its contract (unknown step, unknown status) | Refused. | Nothing is written; the error names the step at fault. |
| The target would land outside `.agent-flow` (a `..` path, `.agent-flow` or `plan.json` linked elsewhere) | Refused. | Nothing is written, inside or outside. |
| No `.agent-flow` directory | The directory is created, the plan is not. | Refused with an error saying the plan is missing; creating a first plan is not this capability (#12). |
| No `plan.json` in an existing `.agent-flow` | Refused. | Error saying the plan is missing. |
| A plan file that is oversized | Refused. | Error saying the plan is too large. |

A replaced plan keeps the access rights of the file it replaces.

Acceptance: `plan-writer` S1-S5 (`features/phase-1/plan-writer.feature`). The
failed-write, access-rights and oversized-plan rows are pinned by unit tests only.

### Capability: every role logs its decisions

Each [[glossary]] role (`pm`, `architect`, `dev-a`, `dev-b`, `qa`, `security`) is
told by an agent rule to log each technical choice it makes as one line in
`.agent-flow/decisions.jsonl`. It serves both runtimes, Claude Code and OpenCode.

| Part of the line | Where it comes from |
|---|---|
| Step | The step in progress, attached automatically; the role does not state it. |
| Role | The role's own id from the list above. |
| Title, why | Written by the role: the choice and the reason for it. |
| Rejected options | Written by the role: what was considered and set aside. |
| Confidence | Written by the role: `high`, `medium` or `low`. |

A logged line obeys the frozen `decisions.jsonl` contract, so the snapshot groups
it by step with no further work. The role rule is `rules/decision-logging.md`.

OpenCode users start OpenCode through the [[glossary]] OpenCode launcher,
`rules/opencode/agent-flow-opencode`. Unless `AGENT_FLOW_HOME` names this
checkout (exactly or through a symlink), the launcher prints one line naming
`AGENT_FLOW_HOME` on stderr and does not start OpenCode; otherwise OpenCode starts
with its arguments unchanged.

Acceptance: `decision-logging` S1-S8 (`features/phase-1/decision-logging.feature`).
Out of scope: logging questions and deviations (Phase 4); wiring the rule into a
real project (#17).

### Capability: checking the contracts of a worktree

Anyone can ask whether every file under a worktree's `.agent-flow/` honours its
frozen contract by running the [[glossary]] contract check on that worktree. It is
read-only: it never creates, edits or removes a file. It serves both runtimes.

| Situation | Behaviour | Outcome |
|---|---|---|
| Every file honours its contract | Each file is reported as checked. | Success; the checked files are listed. |
| A file breaks its contract | The violation is reported. | Failure; the error names the file and, for `decisions.jsonl`, the line. |
| A contract file is a symlink | Refused, not followed. | Failure; the error names the layout. |
| A file whose name is not a contract | Refused. | Failure; the error names the layout. |
| A leftover temporary file | Refused. | Failure; the error names the layout. |
| No `.agent-flow` directory | Refused. | Failure; the error names the layout. |
| No worktree given, or one that is not absolute | Refused as a wrong call, distinct from a contract failure. | A usage failure. |

An unsafe layout is refused as a whole: the check never reports files it could not
read safely.

Acceptance: `contract-check` S1-S3 (`features/phase-1/contract-check.feature`).
The usage-failure row is pinned by unit tests only.

### Capability: Phase 1 accepted on a real issue

Phase 1 is done when a real issue, worked end to end by agents of one runtime,
produces correct files under `.agent-flow/` with no human edit: `plan.json` lists
every step with its start and end, `decisions.jsonl` holds at least one decision
per role that ran, and the [[glossary]] contract check passes. The run is made by
hand, once per runtime (Claude Code, OpenCode v2); it is not automated.

Acceptance: `real-issue-capture` S1 (`features/phase-1/real-issue-capture.feature`,
`@manual`). The setup and evidence procedure is `real-issue-run`
(`docs/technical/capture/real-issue-run.md`).

### Capability: reading the plan on a phone

The operator reads the plan, its requests and its active issues on a phone screen:
steps list one under the other with no horizontal scroll, a tapped step opens its
detail under it, tappable rows are at least 44 px tall, and the copy, order and
markers are the desktop ones. Loading, refused and unreachable polls show fixed
copy, polling continues after a failed poll, and hostile text is stripped, cut to
200 code points and wrapped.

Acceptance: `panel-mobile-display` S1-S10
(`features/phase-9/panel-mobile-display.feature`). Whether the Paseo mobile app
hosts the panel is issue #299, open; the 0.13.0 desktop-only ruling stays in
`docs/technical/paseo/mobile.md` as history.

### Capability: summary first on a phone

The compact panel opens on a precomputed summary instead of the full plan: the
issue and title, one status segment per visible plan step, the current step's
position, title and time, the verified scenario line, contradicted-claim and
proposed-step counts, and the waiting sentence. Unavailable evidence lines are
left out rather than shown as placeholders. The full plan with its decision-detail
buttons opens only when the operator chooses "Open plan and decisions". The wide
layout is unchanged.

Acceptance: `panel-mobile-summary` S1, S4
(`features/phase-9/panel-mobile-summary.feature`); S2 and S3 belong to the
next slice of the story.

## Consequences / Constraints

- **MUST**: a step whose time cannot be trusted shows no time, never a guessed one.
- **MUST NOT**: v1 carry estimates or budgets for a step.
- **MUST**: a record that does not satisfy the decision schema is never written
  to `decisions.jsonl` and never returned as a decision.
- **MUST**: a bad line is reported with its line number, and does not stop the
  reading of the lines after it.
- **MUST NOT**: a reader returns a partial record as if it were valid.
- **MUST**: a request type outside the four listed is refused, never coerced.
- **MUST**: a scope path that could point outside the repository, or that
  matches everything, is refused; an accepted scope lists only repo-relative paths.
- **MUST NOT**: a later answer erase or replace an earlier answer for the same
  request id.
- **MUST**: a plan that fails its contract is never written, and the previous
  plan survives any failed write.
- **MUST NOT**: the plan writer touch any file outside the worktree's `.agent-flow`.
- **Out of scope**: appending to existing files (#35); referential integrity
  between records, including an answer whose request id has no request (no
  ticket owns it yet);
  creating the first plan (#12); the hooks that raise step events (#14, #15);
  the panel display of decisions (#20).
- **MUST**: a decision that cannot be tied to a plan step is never attached to
  another step; it is left out and reported.
- **MUST**: a step with no fact carries an empty fact list, and a consumer reads
  facts from the snapshot only — never by re-reading the decisions file itself.
- **MUST NOT**: a fact be invented for a step, or for a run the capture host did
  not observe; a fact whose run cannot be tied to a step is never pushed onto the
  current step.

## Open questions / Gaps

- [ ] Serializer acceptance (valid → one line; invalid → no line and an error)
  has no Gherkin scenario; it is covered by unit tests only.
- [ ] Schema refusals are not pinned at scenario level: a missing required
  field, a value outside its enum, and an unknown field.
- [ ] `request-contracts` S3 pins only the absolute-path refusal. No scenario
  covers the other unsafe scope entries: a leading `!` or `:`, a control
  character, `..`, a backslash, a bare catch-all.
- [ ] No scenario pins the request id bounds (length, uniqueness within the
  file) or the repeated answer for one id.
- [ ] Per-step facts are pinned as declared only in this catalog: no scenario
  here shows the order of a verified fact relative to the declared ones, or an
  unattached fact. `ci-fact` pins the one issue-level verified fact;
  `snapshot-facts` covers the shape and the declared facts;
  `docs/technical/decisions/verified-facts.md` reads #109 as also shaping an
  issue-level place for unattached facts and CI, while the ticket defers that
  place to #112 and #114. The catalog above states the narrower, delivered
  boundary; the technical record's reading is left to the Architect.
