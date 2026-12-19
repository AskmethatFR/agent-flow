---
id: "active-issue-live-refresh"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-19"
relations:
  depends-on: ["active-issue-attention", "active-issue-discovery", "snapshot-rpc", "host-adapter-boundary"]
  related: ["glossary"]
answers:
  - "When does the panel stop polling active issues, and what refreshes or re-arms it?"
  - "What does attentionRefresh on the get-active-issues reply mean?"
decided_in:
  - "#282"
  - "#283"
---

# Active issue live refresh: a bound failure expires polling until a workspace change

> **One-liner**: The daemon measures each active-issue discovery round and replies `attentionRefresh: 'poll'` only when the round finished within two seconds and omitted no active issue; a `'push'` reply stops the panel's two-second polling until a host workspace change triggers one refresh.
> **Links**: [[active-issue-discovery]] (the discovery RPC and its 20-worktree cap), [[active-issue-attention]] (the attention each entry carries), [[snapshot-rpc]] (workspaceId addressing and reply validation), [[host-adapter-boundary]] (host state stays in the adapter).

## Context

The active issue strip polls every two seconds so attention and presence stay current without reopening the panel. A discovery round that takes longer than the poll interval, or that hides active issues past the twenty-worktree cap, cannot keep that promise: polling again would overlap a slow round and would still miss an omitted issue. The panel needs one rule that says when polling is safe and how a stale strip refreshes without it. The daemon knows the round's elapsed time and omitted count; the panel knows whether a two-second poll is still healthy; the host is the only source of a workspace change.

## Decision / Specification

### Refresh rule in core (`core/src/active-issues/active-issues.ts`)

`ACTIVE_ISSUES_REFRESH_BOUND_MS` is two seconds. `attentionRefreshOf({ elapsedMs, omittedActiveIssues })` returns `'push'` when the round took strictly more than the bound or when at least one active issue was omitted, `'poll'` otherwise. A round of exactly two seconds or a full twenty entries with nothing omitted stays `'poll'`.

### Measurement in the daemon (`daemon/src/active-issues/get-active-issues.ts`)

`GetActiveIssuesDeps` takes an optional `clock` (default `Date.now`); the handler reads it once at entry and once per `active-issues` reply to compute the round's elapsed time. `attentionRefresh` is required on every `active-issues` reply, including the `current-workspace-only` fallback and its empty form; the refusal stays `{ kind: 'refused', reason: 'unknown-worktree' }`.

### RPC contract (`panel/shared/active-issues-rpc.ts`)

The `active-issues` branch requires `attentionRefresh: 'poll' | 'push'`. Both scopes carry it.

### Panel behaviour (`panel/client/use-active-issues.ts`)

| Reply or event | Effect |
|---|---|
| `active-issues` with `attentionRefresh: 'poll'` | the next two-second poll is scheduled |
| `active-issues` with `attentionRefresh: 'push'` | polling expires: no timer is scheduled |
| refused or unreachable reply | the next two-second poll is scheduled |
| workspace change while polling is healthy | no call is made |
| workspace change while expired and no round in flight | one refresh is made now |
| workspace change while a round is in flight | coalesced: at most one follow-up round runs when the current round finishes |
| reply to the follow-up or refresh with `'poll'` | polling is re-armed |

The panel observes workspace changes through the plugin client state hook `useWorkspace`; a change is a new workspace snapshot for the same workspaceId. Leaving the expiry keeps polling re-armed; the next push reply expires it again.

### Considered and rejected

| Option | Why rejected |
|---|---|
| A slow or capped round replies a reason per omitted issue or a duration | the panel needs one decision (poll or wait for push), not the evidence behind it |
| The panel measures the round itself | the panel has no clock rule ([[host-adapter-boundary]] boundary of client code), and the daemon already owns the round |
| A push event from the daemon whenever attention changes | the host only publishes workspace state; the panel already receives it, and push is the expiry release, not a second refresh channel |
| Refresh on every workspace change while healthy | duplicates the two-second poll and lets unrelated workspace churn raise request load |
| A timer that retries after expiry | an omitted or slow round repeats the same bound failure; only a workspace change can make the next round different |

## Consequences / Constraints

- **MUST**: every `active-issues` reply carries `attentionRefresh`, both scopes and the empty current-workspace fallback included; the refusal carries none.
- **MUST**: a round of exactly `ACTIVE_ISSUES_REFRESH_BOUND_MS` and an omitted count of zero both stay `'poll'`.
- **MUST**: a `'push'` reply schedules no poll until the workspace snapshot for the workspace changes; a `'poll'` reply re-arms the two-second poll.
- **MUST**: workspace changes while polling is healthy cause no call, and changes during a round coalesce to at most one follow-up round.
- **MUST NOT**: measure time in the panel or read the host to compute attention refresh.
- **Out of scope**: a push channel carrying attention itself; distinguishing which bound failure occurred on the wire.
