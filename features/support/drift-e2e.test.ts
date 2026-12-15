import { describe, expect, it } from 'vitest'
import { normalRunSnapshot } from './drift-e2e-fixture'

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