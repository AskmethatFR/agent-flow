---
id: "active-issue-attention"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-19"
relations:
  depends-on: ["active-issue-discovery", "snapshot-contract", "queue-snapshot"]
  related: ["glossary", "active-issue-discovery"]
answers:
  - "What attention states does an active issue carry, and in what order do they apply?"
  - "When is an active issue's attention unknown?"
  - "Where is an active issue's attention computed and carried?"
decided_in:
  - "#267"
  - "#275"
  - "#276"
---

# Active issue attention: unknown evidence first, then waiting on you, looping, progressing

> **One-liner**: Core computes one attention state per active issue from its host status, its snapshot errors, its queue readability and omission, and its looping steps; missing, unreadable or truncated evidence is `unknown` before any other state.
> **Links**: [[active-issue-discovery]] (the discovery reply that carries attention), [[snapshot-contract]] (the snapshot attention reads), [[queue-snapshot]] (queue cap, unreadable and omitted requests), [[glossary]] (issue attention).

## Context

The operator reads the attention of each active issue without opening its worktree. The state must come from one place, never from the panel or a host call, and it must not guess when the evidence it reads is incomplete: a stopped host, a snapshot error, unreadable requests or requests past the queue cap can hide a blocking request or a looping step. The acceptance of #267 settles both the readable precedence and the missing-evidence outcome.

## Decision / Specification

### State and precedence (`core/src/active-issues/attention.ts`)

`attentionOf` takes the host status and the active issue snapshot and returns one `IssueAttention` value. Conditions are evaluated in this order:

| Order | Condition | State |
|---|---|---|
| 1 | `hostStatus === 'failed'`, any snapshot error, `snapshot.requestsUnreadable`, or `snapshot.omittedRequests > 0` | `unknown` |
| 2 | `hostStatus === 'needs_input'` or a visible pending blocking request | `waiting_on_you` |
| 3 | at least one snapshot step marked `looping` | `looping` |
| 4 | otherwise | `progressing` |

`unknown` wins over waiting on you and looping: a failed host with a blocking request and a looping step reads `unknown`, as does a snapshot error with a looping step, unreadable requests with a looping step, and omitted pending requests. The state is computed for every entry of the discovery reply and of the current-workspace fallback in `daemon/src/active-issues/get-active-issues.ts`; an `unknown` active issue stays listed, it is not omitted. The panel RPC mirror `panel/shared/active-issues-rpc.ts` accepts the four values.

### Considered and rejected

| Option | Why rejected |
|---|---|
| Read the visible subset and report `waiting_on_you` or `progressing` when requests are unreadable or some are omitted | an omitted or unreadable blocking request would disappear behind a misleading state; `unknown` says the evidence is not complete |
| Check waiting on you and looping before missing evidence | a failed host with blocking input and a looping step is `unknown` (S4), so incomplete evidence cannot be masked by a visible signal |
| Compute attention in the daemon or the panel | the rule belongs to core where the host is absent; the daemon only passes host status and file-built snapshot, the panel only displays what it receives |

## Consequences / Constraints

- **MUST**: `attentionOf` returns `unknown` before `waiting_on_you`, `looping` and `progressing` for a failed host status, any snapshot error, unreadable requests and omitted pending requests.
- **MUST**: a readable issue follows `waiting_on_you` before `looping` before `progressing`.
- **MUST**: the discovery reply and the current-workspace fallback carry `attention` on every entry, and the RPC schema accepts `unknown`.
- **MUST NOT**: drop an active issue because its attention is `unknown`, or read the host to compute attention.
- **Out of scope**: distinguishing which evidence made attention unknown on the wire; the single `unknown` value is the contract.
