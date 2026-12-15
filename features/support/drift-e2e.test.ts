import { rmSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { digestOf } from '@agent-flow/core/drift'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { normalRunSnapshot } from './drift-e2e-fixture'
import { planWithProposedStep } from './drift-e2e-fixture'
// S2 (drift-e2e): the helpers the out-of-scope slice adds — the recorded scope run, the sandbox repo and the
// provoked snapshot.
import { provokedRunSnapshot, recordedTouches, sandboxRepo, scopeRunsOf } from './drift-e2e-fixture'

// drift-e2e/S2 (features/phase-5/drift-e2e.feature): the normal run's quiet baseline — the recorded
// plan of issue #77 is read as a fixture and listed with zero items and no looping mark, the state
// the false positives of a normal run are counted against. The run ended 2026-11-07T14:36:09Z
// (run-setup.txt:9); the snapshot's clock is fixed after it.
const now = new Date('2026-11-07T14:36:09Z')

describe('the drift-e2e harness on the recorded normal run', () => {
  it('recorded_plan_is_the_quiet_baseline', () => {
    const snapshot = normalRunSnapshot(now)
    expect(snapshot.issue).toBe('#77')
    expect(snapshot.steps).toHaveLength(6)
    expect(snapshot.steps.filter(({ origin }) => origin === 'planned')).toHaveLength(6)
    expect(snapshot.queue).toEqual([])
    expect(snapshot.errors).toEqual([])
  })

  it('normal_run_lists_no_detected_item', () => {
    const snapshot = normalRunSnapshot(now)
    expect(snapshot.queue.filter(({ origin }) => origin === 'detected')).toEqual([])
    expect(snapshot.steps.filter(({ looping }) => looping === true)).toEqual([])
  })
})

// drift-e2e/S2: one edited file outside the recorded scope is listed once, issue-level, naming the file.
describe('the drift-e2e harness on an edit outside the scope', () => {
  it('edited_file_outside_the_scope_is_listed_once', () => {
    const repo = sandboxRepo('daemon/src/main.ts')
    try {
      const snapshot = provokedRunSnapshot(now, {
        scopeRuns: scopeRunsOf(recordedTouches, repo.base),
        gitChanges: repo.gitChanges,
      })
      expect(snapshot.queue).toHaveLength(1)
      expect(snapshot.queue[0]?.id).toBe(`drift:out_of_scope:${digestOf('daemon/src/main.ts')}`)
      expect(snapshot.queue[0]?.type).toBe('out_of_scope')
      expect(snapshot.queue[0]?.step).toBeNull()
      expect(snapshot.queue[0]?.text).toBe('daemon/src/main.ts')
      expect(snapshot.errors).toEqual([])
    } finally {
      rmSync(repo.dir, { recursive: true, force: true })
    }
  })
})

// S3 (drift-e2e): a step created after the plan started is one added_step item, on its own step, and the
// planned steps raise none. The run keeps the operator's standard-steps.json title "2. Cross-review".
describe('the drift-e2e harness on a step created after the plan started', () => {
  it('step_created_after_the_start_is_named_one_item', () => {
    const plan = JSON.parse(planWithProposedStep()) as { steps: readonly { id: string; title: string }[] }
    const [proposed] = plan.steps.slice(-1)
    const snapshot = buildSnapshot(
      { plan: planWithProposedStep(), standardSteps: JSON.stringify({ titles: ['2. Cross-review'] }) },
      now,
    )
    expect(snapshot.steps).toHaveLength(7)
    expect(snapshot.queue).toHaveLength(1)
    expect(snapshot.queue[0]?.id).toBe(`drift:added_step:${digestOf(proposed.id)}`)
    expect(snapshot.queue[0]?.type).toBe('added_step')
    expect(snapshot.queue[0]?.step).toBe(proposed.id)
    expect(snapshot.queue[0]?.text).toBe(proposed.title)
    expect(snapshot.queue[0]?.origin).toBe('detected')
    const plannedIds = plan.steps.slice(0, -1).map(({ id }) => id)
    expect(snapshot.queue.filter(({ step }) => step !== null && plannedIds.includes(step))).toEqual([])
    expect(snapshot.errors).toEqual([])
  })
})