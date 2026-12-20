---
id: "standalone-active-issue-discovery"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-20"
relations:
  depends-on: ["active-issue-discovery", "active-issue-attention", "host-adapter-boundary"]
  related: ["glossary", "feature-catalog"]
answers:
  - "How does standalone Agent Flow discover current-project active issues without Paseo?"
  - "Which safe labels does standalone discovery return, and what does it never disclose?"
decided_in:
  - "#294"
---

# Standalone active issue discovery: local host adapter and safe labels

> **One-liner**: The `local` host adapter projects local worktree descriptors to safe fields, applies core's active-issue rule and attention, and returns only the title and attention labels of the current project's active issues, never a path or repository URL.
> **Links**: [[active-issue-discovery]] (the Paseo discovery contract and the 20-worktree cap), [[active-issue-attention]] (attention precedence), [[host-adapter-boundary]] (host state stays in the adapter), [[glossary]], [[feature-catalog]].

## Context

The operator must discover the current project's active issues outside Paseo, with the same
core rules and `.agent-flow/` contracts unchanged. Local worktree descriptors can carry a
workspace path and a repository URL, which must never leave the host adapter, and a standalone
surface needs safe labels before it needs full snapshots. The local host is a sibling adapter
of the Paseo daemon, not a second core.

## Decision / Specification

### Local host adapter (`local/src/active-issues/`)

| Concern | Decision | Rationale |
|---|---|---|
| Package | new workspace package `@agent-flow/local`, exporting `./*` from `local/src/*/index.ts` | same shape as `core`, `daemon` and the capture packages |
| Shared readers | reuse the confined snapshot readers exported by `@agent-flow/daemon/snapshot` | one confinement chain for both hosts, no second file reader |
| Descriptor projection | `localWorktreeOf` keeps only `workspaceId` (from the descriptor id), `projectId`, `status` and `worktreeRoot`; a missing, non-string or relative worktree root drops the descriptor | the path and repository URL stay on the host ([[host-adapter-boundary]]) |
| Source port | `LocalWorktreeSource` supplies `current()` and `list(projectId)`; `createLocalWorktreeSource` wraps fixed descriptors | the local host owns worktree admission; the use case stays testable without a host |
| Use case | `createGetActiveIssues` resolves the current descriptor, skips other-project and host-done descriptors before any path read, applies core `activeWorktreesOf`, builds each kept worktree's file-only snapshot and computes `attentionOf` | no business rule in the host adapter; core remains the single owner of the active and attention rules |
| Safe labels | an entry carries only `workspaceId`, `title` and `attention` | the standalone surface lists titles and attention states without receiving paths, repository URLs or host error text |
| Refusal | an unknown or unusable current workspace returns `{ kind: 'refused', reason: 'unknown-worktree' }`; a rejected enumeration yields an empty `active-issues` reply | a refusal stays a value; the fallback scope is left to the denied-enumeration slice |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Reuse the Paseo `createGetActiveIssues` handler directly | it owns the Paseo source and descriptor shape; the local adapter owns its own admitted worktrees while sharing only the confined readers and core rules |
| Return the full snapshot in the discovery reply | the standalone surface needs safe labels first; list and detail are separate concerns for later slices |
| Scan git worktrees automatically to build the source | operator-supplied local worktrees are the boundary's decided default; discovery of worktrees is not part of this slice |
| Drop the sentinel fields only when serializing the reply | a field left on the host object can leak through a later projection or log; project once, before any read |

## Consequences / Constraints

- **MUST**: every descriptor is projected before any worktree path or plan is read; another-project and host-done descriptors are skipped before any read.
- **MUST**: the standalone discovery reply carries no path, repository URL, or host error text.
- **MUST**: the active rule, cap, and attention come from core; the local adapter adds no business rule.
- **MUST NOT**: change `core` or the frozen `.agent-flow/` contracts for the standalone host.
- **Out of scope**: the standalone UI, the denied-enumeration fallback scope, and the detail snapshot of a selected issue.
