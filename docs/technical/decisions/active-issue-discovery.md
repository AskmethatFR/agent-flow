---
id: "active-issue-discovery"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-18"
relations:
  depends-on: ["snapshot-rpc", "snapshot-contract", "host-adapter-boundary"]
  related: ["queue-snapshot", "glossary"]
answers:
  - "What is the get-active-issues RPC's input and reply shape, and what does scope carry?"
  - "Which worktrees count as active issues, and how many are kept?"
  - "What does the discovery snapshot read, and what does the reply never disclose?"
  - "What happens when the host denies worktree enumeration?"
decided_in:
  - "#266"
---

# Active issue discovery: get-active-issues, scope, cap and fallback

> **One-liner**: The daemon answers `get-active-issues` for one workspace with the active worktrees of its project, each carrying a file-only snapshot, and says in `scope` whether it enumerated the project or fell back to the current workspace alone.
> **Links**: [[snapshot-rpc]] (workspaceId addressing, refusal as a value, confinement chain), [[snapshot-contract]] (the transported snapshot), [[host-adapter-boundary]] (no path leaves the host), [[queue-snapshot]], [[glossary]] (active worktree, active issue snapshot, current workspace only).

## Context

The panel needs to find the active issues of the current project without being handed host paths or repository URLs and without the host computing anything. The same discovery must stay bounded when a project has many worktrees, and must still say something useful when the host refuses to enumerate worktrees. The user ruled the reply shape: it carries a required top-level `scope` on every `active-issues` reply, including the empty fallback.

## Decision / Specification

### RPC contract (`panel/shared/active-issues-rpc.ts`)

| Concern | Decision | Rationale |
|---|---|---|
| Name | `get-active-issues` | the wire name the SDK accepts for the discovery RPC |
| Input | `z.strictObject({ workspaceId: z.string().min(1).max(256) })` | the same workspaceId addressing as `get-snapshot` ([[snapshot-rpc]]) |
| Reply | `{ kind: 'active-issues', scope, entries, omittedActiveIssues }` or `{ kind: 'refused', reason: 'unknown-worktree' }`, returned and never thrown | a refusal stays a value ([[snapshot-rpc]]) |
| `scope` | required `'current-project' \| 'current-workspace-only'` on every `active-issues` reply, the empty fallback included | tells an empty result from "enumeration was refused"; user ruling |
| Entries | keyed by `workspaceId`; each `{ workspaceId, snapshot, label? }` | the panel addresses worktrees by `workspaceId`; the optional `label` stays for the UI fallback |
| Discovery snapshot | file-only: `buildSnapshot(files, now)` from files read through the daemon's confined reader; no host agent, CI or git read | the host does not compute the snapshot, and discovery never calls three host APIs per worktree |
| No disclosure | the reply carries no path and no repository URL; the host descriptor is projected to `workspaceId`, `projectId`, `status`, `worktreeRoot` before anything is read | the path and repository URL stay on the host ([[host-adapter-boundary]]) |
| Boundary bounds | output entries `.max(20)`, entry `workspaceId` `.max(256)`, entry object strict | defense in depth on the RPC boundary, mirroring the core cap and the input bound |

### Active rule in core (`core/src/active-issues/active-issues.ts`)

A worktree is active when its host `projectId` is the current project, its host status is not `done`, and its accepted plan has at least one step whose status is not `done`. Core applies that rule once and keeps at most twenty active worktrees; the active worktrees past the cap are counted in `omittedActiveIssues`, and inactive worktrees count towards neither the cap nor the omitted count.

| Concern | Decision | Rationale |
|---|---|---|
| Location | `activeWorktreesOf` in `core`, pure and tested classicist style | the rule is business logic and belongs where the host is absent |
| Cap | `MAX_ACTIVE_ISSUES = 20` applied after filtering to active worktrees | bounds the reply while the omitted count stays truthful |
| Projection | the descriptor is read only for `id`, `projectId`, `status` and `project.checkout.worktreeRoot` | no other host field reaches the daemon's filter or the reply |

### Discovery flow in the daemon (`daemon/src/active-issues/get-active-issues.ts`)

| Step | Behaviour |
|---|---|
| Lookup | resolve the requested `workspaceId` through the host's workspace ref; a failed read, an unknown workspace, an empty `projectId` or an unresolvable worktree root refuses with `unknown-worktree` |
| Filter before reads | project and host-done filtering runs before any `realpath` and before any `plan.json` read, so another project's or a host-done worktree is never touched |
| Plan reuse | each surviving candidate's `plan.json` is read once through the confined reader and reused for the snapshot; the remaining snapshot files are read only for the worktrees kept after the cap |
| Reply | set `scope: 'current-project'`, the entries in core order and the core omitted count |
| Snapshot | build each kept worktree's snapshot with `buildSnapshot(readSnapshotFiles(...), now())`; no agent state, CI or git read is performed |

### Denied enumeration and scope

When `source.list` rejects, the daemon falls back to the current workspace's snapshot: it builds that snapshot from files only, sets `scope: 'current-workspace-only'`, labels the single entry for the UI, and reports `omittedActiveIssues: 0`. When the current workspace has no readable issue snapshot, the fallback is an empty `active-issues` reply that still carries `scope: 'current-workspace-only'`, so it cannot be confused with an enumerated project with no active worktree.

Every `list()` rejection is treated as a denied enumeration, not only a permission error: the Paseo workspace-list error exposes no stable code separating an authorization refusal from a transient failure. A transient failure therefore surfaces as a `current-workspace-only` scope, never as a project-wide answer, and the reply never carries the host error text.

### Considered and rejected

| Option | Why rejected |
|---|---|
| A per-entry optional `label` only, with no top-level `scope` | an empty fallback and an enumerated empty result were indistinguishable; user ruling added `scope` |
| Refusing the request when enumeration fails | the operator still needs the current workspace snapshot; the fallback keeps it and the scope states the limit |
| Reading `plan.json` for every listed descriptor before filtering, or reading it twice | needless reads of other-project and host-done worktrees, and a duplicated read per kept worktree |
| Sharing the plan read by letting `buildSnapshot` read files itself | core stays pure; the daemon reads files once and passes the plan to the snapshot input reader |
| Returning a workspace path or repository URL to identify entries | forbidden by the host-adapter boundary; `workspaceId` identifies entries |
| A distinct refusal reason for a host error on enumeration | the panel has one fallback surface; a host-error reason is a later additive member if needed |

## Consequences / Constraints

- **MUST**: every `active-issues` reply carries a required `scope`, including an empty result and the current-workspace fallback.
- **MUST**: `scope` is `'current-project'` after a successful enumeration and `'current-workspace-only'` after a denied enumeration.
- **MUST**: the core active rule filters on current project, host status not `done`, and an accepted plan with an unfinished step, then caps at twenty and counts the active worktrees past the cap.
- **MUST NOT**: read a worktree's path or `plan.json` when its descriptor is from another project or marked done by the host.
- **MUST NOT**: let the discovery snapshot call the host for agent state, CI or git changes; the daemon passes files to `buildSnapshot` only.
- **MUST NOT**: put a path, a repository URL, or a host error text in the reply.
- **MUST**: the RPC boundary refuses more than twenty entries and a `workspaceId` over 256 characters.
- **MUST**: the `plan.json` of a kept worktree is read once and reused for its snapshot.
- **Out of scope**: the panel surface that displays active issues, push updates, and host error distinctions beyond the current-workspace fallback.

## Open questions / Gaps

- [ ] The panel does not display active issues yet; the RPC reply is tested at the daemon, RPC and step level only.
- [ ] A distinct `host-error` refusal or fallback marker is not scheduled; every `list()` rejection remains a `current-workspace-only` fallback.
