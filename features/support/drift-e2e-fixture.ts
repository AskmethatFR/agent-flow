import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot, SnapshotFiles } from '@agent-flow/core/snapshot'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// The recorded normal run of issue #77: the plan the drift-e2e feature re-runs live from (drift-e2e/S2).
const recordedPlanFile = join(
  repoRoot,
  'docs/technical/capture/evidence/real-issue-run/claude-code/plan.json',
)

// The operator's standard-steps.json of the normal run, naming "2. Cross-review" (drift-e2e/S2's Given).
const operatorStandardSteps = JSON.stringify({ titles: ['2. Cross-review'] })

// The captured files of the normal run: the recorded plan and the operator's titles, and nothing else —
// no scope run, no git changes, no facts (drift-e2e/S2's When clause).
const capturedFiles = (): SnapshotFiles => ({
  plan: readFileSync(recordedPlanFile, 'utf8'),
  standardSteps: operatorStandardSteps,
})

// DriftRun: the snapshot the harness builds for one run's captured files, exposing the queue, the
// per-step looping marks and the per-step evidence.
export const normalRunSnapshot = (now: Date): Snapshot => buildSnapshot(capturedFiles(), now)