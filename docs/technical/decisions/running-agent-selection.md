---
id: "running-agent-selection"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-24"
relations:
  depends-on: ["active-issue-discovery", "snapshot-agent-state", "snapshot-rpc", "host-adapter-boundary"]
  related: ["glossary", "feature-catalog"]
answers:
  - "Which worktrees and agents may the running agent picker offer, and what does a selection return?"
  - "Which RPCs carry the picker's choices and the selection, and what do they refuse?"
decided_in:
  - "#291"
---

# Running agent selection: eligible plan-less running agents, re-validated on selection

> **One-liner**: Core accepts a running agent of the current project only on a worktree with no accepted plan and a host agent whose display state is running; the daemon offers those as choices labelled with the workspace title, else its name, else `Unnamed workspace`, and re-validates every chosen workspace before returning a selection or a refusal.
> **Links**: [[active-issue-discovery]] (workspaceId addressing, descriptor projection, host refusal as a value), [[snapshot-agent-state]] (host status to display state), [[snapshot-rpc]] (reply validation), [[host-adapter-boundary]] (paths stay in the daemon), [[glossary]], [[feature-catalog]].

## Context

The operator needs to pick a running agent on a worktree that has no plan yet, to follow that agent and its worktree separately from the active issue strip, which lists only worktrees with an unfinished plan. The panel never computes eligibility and never reads the host: core owns the rule, the daemon reads the plan and the host agent, and the panel only shows choices, the selected agent and its state. The selection must refuse anything else, including a stale or unknown choice, without losing the current selection.

## Decision / Specification

### Eligibility rule in core (`core/src/active-issues/running-agent.ts`)

A candidate is eligible when all three hold:

| Condition | Rule |
|---|---|
| Project | its host `projectId` equals the current workspace's project |
| Plan | the worktree is plan-less: its `plan.json` read is not an accepted plan (missing, unreadable, malformed) |
| Agent | its host agent status maps through the snapshot display state to `running` (`running` or `initializing`) |

An eligible candidate becomes one choice `{ workspaceId, label, state: "running" }`. The label is the trimmed workspace title, else its trimmed name, else `Unnamed workspace`; a blank value or one equal to the workspace id is skipped. The choice list keeps candidate order and is capped at twenty (`MAX_RUNNING_AGENTS`); candidates past the cap are not listed and no omitted count is carried in this slice.

### RPC contracts (`panel/shared/agent-selection-rpc.ts`)

| RPC | Input | Reply |
|---|---|---|
| `get-running-agents` | `{ workspaceId }` bounded to 256 | `{ kind: 'running-agents', choices }` (at most twenty) or `{ kind: 'refused', reason: 'unknown-worktree' }` |
| `select-agent` | `{ workspaceId, chosenWorkspaceId }`, each bounded to 256 | `{ kind: 'selected', selection }` or `{ kind: 'refused', reason: 'unknown-worktree' \| 'ineligible-agent' }` |

Every reply object is strict; a choice is `{ workspaceId, label, state: 'running' }` with no other fields. A refusal is a value, never a thrown error, and carries no path or host error text.

### Daemon flow (`daemon/src/agent-selection/select-agent.ts`)

| Step | Behaviour |
|---|---|
| Current workspace | resolve through the host's workspace ref; an unknown workspace, a rejected lookup or an empty project id refuses with `unknown-worktree` |
| Listing | enumerate the current project's worktrees; a denied enumeration returns no choices; project another project's descriptor or one without a usable root before any worktree read; read `plan.json` once and ask the host agent on the resolved worktree |
| Agent read | a failed host agent listing counts as no running status, never as an error text; plan-less non-running agents are filtered out |
| Selection | resolve the current workspace and the chosen workspace; refuse `unknown-worktree` when the chosen workspace or its root is unknown; refuse `ineligible-agent` for another project before any worktree read; then apply the core choice rule |

### Panel behaviour (`panel/client/use-running-agent-selection.ts`, `running-agent-picker.tsx`)

The hook loads the choices of the current workspace when the panel opens and holds the selection in memory. `select-agent` is called on a choice press: a `selected` reply replaces the selection; a refusal or a failed call leaves the current selection unchanged. The picker renders the selected agent (`Selected agent`, its label, state and workspace id, in a 2-point accent frame with or without an open action) above the remaining choices; a choice whose workspace id is selected is not offered again. Every row shows the label as primary text and the workspace id as 12-point secondary text, is full-width and at least 44 points tall. With no choice and no selection it renders nothing. Labels and workspace ids pass the same control-stripping and 200-code-point bound as the other panel text.

### Considered and rejected

| Option | Why rejected |
|---|---|
| One RPC that both lists the choices and records a selection | the panel reads choices on open and posts a choice later; one contract with two shapes hides which call may refuse |
| Let the panel filter choices or trust the pressed choice | the panel never computes eligibility ([[host-adapter-boundary]]); a stale choice must still be refused by the daemon |
| Treat only a literally missing plan file as plan-less | a malformed or unreadable plan also belongs to no active issue; its running agent stays reachable through the picker while the plan is unusable |
| Return a distinct refusal reason per ineligible case | the panel only needs to keep its selection; the distinction adds wire values no surface shows |
| Store the selection in the host or a file | the selection is panel view state, not run data; it lives until the panel forgets it |

## Consequences / Constraints

- **MUST**: offer and select a running agent only from the current project, on a worktree with no accepted plan, with a host agent whose display state is running.
- **MUST**: re-validate the chosen workspace in the daemon; a refusal or a failed call changes no selection.
- **MUST**: keep host paths, worktree roots and host error text off the RPC replies and out of the panel.
- **MUST NOT**: let the panel compute eligibility or map host statuses.
- **Out of scope**: opening the selected worktree's detail, changing or clearing a selection from the UI, following the selection across workspace changes, and listing agents that are stopped or have no plan-less worktree.
