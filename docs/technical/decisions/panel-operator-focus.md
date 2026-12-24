---
id: "panel-operator-focus"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-24"
relations:
  depends-on: ["snapshot-contract", "snapshot-summary"]
  related: ["queue-snapshot"]
answers:
  - "Why is the panel verdict one sentence, and where is it built?"
  - "Where does the operator see that a pending request blocks an agent?"
decided_in:
  - "#401"
  - "#407"
---

# Panel operator focus: one verdict sentence, pending count and Blocking beside To decide

> **One-liner**: core builds the whole verdict as one sentence, the step, then the verified scenarios, then what waits; the To decide heading carries `N pending` and, when a listed request is blocking, a `Blocking` pill.
> **Links**: [[snapshot-contract]] (field shape unchanged), [[snapshot-summary]] (same wording on the phone card), [[queue-snapshot]] (count and order).

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Verdict | `verdictOf` (`core/src/snapshot/verdict.ts`) joins its clauses with `; ` and ends with one full stop: `Step 4 of 7, Implementation for 38 min; 3 of 5 scenarios green (verified); 1 decision is waiting for you.` | the step and waiting clauses hold commas, so a comma would not separate them |
| Missing clause | a clause with no evidence is left out; the first one left is capitalised (`Nothing is waiting for you.`) | the sentence stays correct for any subset |
| Scenarios wording | `scenariosLineOf` serves both the verdict and the summary | the wide and phone views cannot drift apart |
| Count | the badge reads `N pending`, beside the heading on wide and directly under it on compact | a bare number did not say what it counted; a phone shows nothing side by side (`panel-mobile-display/S1`) |
| Blocking | a filled pill in the warning colour, after the count and before any request, and on each blocking request | the queue stays oldest first, so a blocking request may sit below the fold |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Append the scenarios in the panel | the panel computes nothing, and the clause landed after the waiting one, unpunctuated |
| Move blocking requests to the top of the queue | every surface shows the snapshot order, oldest first ([[queue-snapshot]]) |

## Consequences / Constraints

- **MUST**: a new verdict clause is added in core, never in the panel.
- **Limit**: the heading's pill reads the listed requests only; a blocking request past the cap of 50 is not marked.
