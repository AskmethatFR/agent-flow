---
id: "snapshot-summary"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-24"
relations:
  depends-on: ["snapshot-contract", "snapshot-rpc", "snapshot-facts"]
  related: ["queue-snapshot"]
answers:
  - "What does the phone summary carry, and why is it computed in core?"
  - "When is the summary field present on the snapshot?"
  - "What does the compact panel show before and after the operator opens the full plan?"
decided_in:
  - "#356"
  - "#396"
---

# Snapshot summary: a precomputed phone summary, shown before the full plan

> **One-liner**: `Snapshot` gains an optional `summary` computed in core by `summaryOf` (`core/src/snapshot/summary.ts`) for a readable plan: the visible step-status segments, the current step's `Step N of M` position, title and time, the scenario evidence line, contradicted-claim and proposed-step counts, and the verdict's waiting sentence. The compact panel opens on that card and hides the full plan and To decide behind "Open plan and decisions"; the wide layout stays unchanged.
> **Links**: [[snapshot-contract]] (additive-only rule), [[snapshot-rpc]] (wire mirror), [[snapshot-facts]] (contradicted fact origin), [[queue-snapshot]] (queue count and order).

## Context

The compact panel opened directly on the full plan rail, so a phone operator had to scroll through every step before reaching the proven status and the decisions waiting on them. The wide layout already works and stays as it is. The panel computes nothing: status words, counts and waiting sentences already come from core, so the compact card's wording belongs in core beside the verdict.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Field | top-level optional `summary` on `Snapshot`, absent when `plan.json` is missing or unreadable; a readable plan always carries it | additive under [[snapshot-contract]]; no summary for a plan that has none |
| Shape | `segments` (one `todo \| in_progress \| done \| contradicted` per visible step), and optional `stepPosition`, `stepTitle`, `stepTime`, `scenarios`, `contradictedClaims`, `proposedSteps`, `waiting` strings | the panel prints the strings it is given; absence means the evidence is unavailable, so no placeholder ships |
| Visible steps | the verdict's filter: a proposed step still `todo` is left out of the segments and the `Step N of M` total | one rule for both sentences (`visibleStepsOf`, `core/src/snapshot/verdict.ts`) |
| Segments | a step with a `contradicted` fact is `contradicted`; otherwise its status | the rail already shows contradicted claims; the summary marks the step instead of hiding the claim |
| Lines | scenarios line only when a cucumber-js fact exists (`N of M scenarios green (verified)`); contradicted/proposed lines with singular/plural wording and omitted at zero; waiting line from `waitingSentenceOf` (`Nothing is waiting for you.` when empty, absent when requests are unreadable) | same waiting sentence as the verdict; no unavailable count ever renders |
| Counts | contradicted claims are the `contradicted` facts over all steps; proposed steps are `origin: proposed` with status `todo` | an approved proposed step is ordinary progress; a waiting one is counted once |
| Wire | `SnapshotSummarySchema` mirrors the field and stays optional (`panel/shared/snapshot-rpc.ts`) | the type-equality pin holds core and wire equal |
| Compact panel | when compact and `summary` is present, `PlanRail` renders the summary card first, with an "Open plan and decisions" button (at least 44 px tall); choosing it swaps the summary for a "Back to summary" button, the compact plan card (step rows and detail buttons; a second tap closes an open step) and then its To decide card | the full plan and step details stay hidden until chosen; a snapshot without `summary` keeps the old compact layout |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Build the summary strings in the panel from `steps`, `queue` and `scenarios` | the panel would compute status, plurals and waiting time, duplicating core rules |
| A second `get-summary` RPC | two polls and two `now` values, disagreeing with the snapshot |
| A required `summary` field | older snapshot readers and responses would break under the additive rule |
| Keep the summary visible after opening the full plan | the reveal replaces the summary with the full plan rather than stacking two plan views on a phone |

## Consequences / Constraints

- **MUST**: the summary is derived from the same `steps`, `queue` and scenario facts as the verdict; `verdict` and `summary` never disagree on a waiting count or step position.
- **MUST**: every optional summary line is absent, never `0` or a placeholder, when its evidence is unavailable.
- **MUST**: a snapshot with no `summary` (an older reader or a plan-less workspace) renders the compact layout as before.
- **Cost**: one extra bounded object per snapshot and one additive field on the active-issues entries that reuse `SnapshotSchema`.
- **Out of scope**: changing the wide layout, a new queue interaction, or any `.agent-flow/` contract.
