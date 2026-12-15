# drift-e2e evidence — the live run's verdict, committed

The evidence of the drift-e2e feature (`features/phase-5/drift-e2e.feature`): one directory per
live run, holding the captured files the verdict reads and the verdict itself.

| Rule | Detail |
|---|---|
| Location | `docs/technical/capture/evidence/drift-e2e/<run>/`, one directory per run, as `docs/technical/capture/evidence/real-issue-run/<runtime>/` (`docs/technical/capture/real-issue-run.md:96`) |
| Kept | the captured files the verdict reads under their capture names (`plan.json`, `standard-steps.json`, `scope-runs.jsonl`, `git-changes`, the `.feature diff`, `verified-facts.jsonl` — `features/support/drift-e2e-verdict.ts:76-88`), and `verdict.json` |
| Before any copy | scan every kept file for secrets and home paths (patterns: `spikes/capture/shared/secrets.mjs:1-19`) |
| On a hit | commit hashes only, never the file, and file a defect (`docs/technical/capture/real-issue-run.md:96-99`) |

The evidence is committed, so a home path or a secret in a kept file would be committed with it:
the scan above runs before any copy, and the file never enters the commit on a hit.

## What `verdict.json` must contain

The `Verdict` shape of `features/support/drift-e2e-verdict.ts` (`verdictOf`, lines 21-24), filled
from the run's captured files:

| Field | Content |
|---|---|
| `detectors.out_of_scope` / `added_step` / `out_of_spec` / `loop` | per detector: `count`, and `items` — each item's `id`, its `source` (the file or the step that provoked it), `secondsUntilShown`, and its `falsePositive` classification |
| `drop` | the detectors carrying any false positive, named for dropping; the bar is zero flagged items on normal runs (drift-e2e/S2) |

The re-run's second finding — the target checkout held no `node_modules`, so vitest could not
resolve from the target itself (the 2026-12-14 comment on #240, a blocking request) — is pinned by
`baselineOf(targetDir)` in `features/support/drift-e2e-baseline.ts`: it returns `{ ok: false,
missing: 'node_modules' }` when the target has no `node_modules`, naming it. The baseline test
`missing_node_modules_in_the_target_fails_the_baseline`
(`features/support/drift-e2e.test.ts`) runs `baselineOf` against a target without `node_modules`
and fails when the baseline does not report the missing directory.