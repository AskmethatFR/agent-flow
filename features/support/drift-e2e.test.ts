import { rmSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { digestOf } from '@agent-flow/core/drift'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { normalRunSnapshot } from './drift-e2e-fixture'
import { operatorStandardSteps, planWithProposedStep } from './drift-e2e-fixture'
// S2 (drift-e2e): the helpers the out-of-scope slice adds — the recorded scope run, the sandbox repo and the
// provoked snapshot.
import { provokedRunSnapshot, recordedTouches, sandboxRepo, scopeRunsOf } from './drift-e2e-fixture'
// S4 (drift-e2e): the helpers the out_of_spec slice adds — the recorded plan text and the feature sandbox.
import { featureDiffOf, recordedPlanText } from './drift-e2e-fixture'
// S5 (drift-e2e): the helper the looping slice adds — one verified-fact:2 line carrying the step's failures.
import { factLine } from './drift-e2e-fixture'
// S8 (drift-e2e): the baseline helper the re-run-target slice adds — the target's readiness check.
import { baselineOf } from './drift-e2e-baseline'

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
    const proposed = plan.steps.at(-1)
    if (proposed === undefined) throw new Error('the proposed step is missing from the plan')
    const snapshot = buildSnapshot(
      { plan: planWithProposedStep(), standardSteps: operatorStandardSteps },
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

// S4 (drift-e2e): the recorded features/phase-5/scenario-drift.feature sits at the base of a real git tree; one
// Then line of its scenario S1 changes in the worktree, and the snapshot reads the .feature diff git gives.
describe('the drift-e2e harness on a changed Then in the recorded scenario-drift feature', () => {
  it('changed_then_in_an_existing_scenario_is_out_of_spec', () => {
    const sandbox = featureDiffOf((recorded) =>
      recorded.replace(
        '    Then the To decide queue lists one out_of_spec item for "features/phase-9/sample.feature" scenario "S4"',
        '    Then the To decide queue lists two out_of_spec items for that scenario',
      ),
    )
    try {
      const snapshot = buildSnapshot(
        { plan: recordedPlanText(), standardSteps: operatorStandardSteps, featureDiff: sandbox.featureDiff },
        now,
      )
      expect(snapshot.queue).toHaveLength(1)
      expect(snapshot.queue[0]?.id).toBe(`drift:out_of_spec:${digestOf('features/phase-5/scenario-drift.feature\0S1')}`)
      expect(snapshot.queue[0]?.type).toBe('out_of_spec')
      expect(snapshot.queue[0]?.step).toBeNull()
      expect(snapshot.queue[0]?.origin).toBe('detected')
      expect(snapshot.queue[0]?.text).toBe('features/phase-5/scenario-drift.feature, scenario S1: a step changed')
      expect(snapshot.errors).toEqual([])
    } finally {
      rmSync(sandbox.dir, { recursive: true, force: true })
    }
  })
})

// S4 (drift-e2e): a scenario appended to the same file after the last one is no drift: only base-side
// scenarios are read, and the appended scenario keeps the body of the one before it.
describe('the drift-e2e harness on a scenario appended to the recorded scenario-drift feature', () => {
  it('appended_scenario_is_no_out_of_spec_item', () => {
    const sandbox = featureDiffOf((recorded) =>
      `${recorded}\n  @scenario:S11\n  Scenario: A new scenario is no drift\n    Given a recorded base\n    When the panel polls the snapshot\n    Then the To decide queue lists no out_of_spec item\n`,
    )
    try {
      const snapshot = buildSnapshot(
        { plan: recordedPlanText(), standardSteps: operatorStandardSteps, featureDiff: sandbox.featureDiff },
        now,
      )
      expect(snapshot.queue).toEqual([])
      expect(snapshot.errors).toEqual([])
    } finally {
      rmSync(sandbox.dir, { recursive: true, force: true })
    }
  })
})

// S5 (drift-e2e): the loop counter reads the verified-facts entries only (snapshot.ts:618-623): three
// captured runs of the dev-a step with the same failing test and fingerprint mark the step Looping, two
// leave the key absent. The dev-a step of the recorded plan is "2" (Implementation).
describe('the drift-e2e harness on identical failures of the dev-a step', () => {
  const failing = [{ test: 'core/src/drift/loop.test.ts > counts three', fingerprint: digestOf('boom') }]

  const failingRunSnapshot = (runs: number) =>
    buildSnapshot(
      {
        plan: recordedPlanText(),
        standardSteps: operatorStandardSteps,
        verifiedFacts: {
          entries: Array.from({ length: runs }, () => ({ step: '2', text: factLine('2', failing) })),
          unattached: [],
          errors: [],
        },
      },
      now,
    )

  it('three_identical_failures_mark_the_step_looping', () => {
    const snapshot = failingRunSnapshot(3)
    expect(snapshot.steps.find(({ id }) => id === '2')?.looping).toBe(true)
    expect(snapshot.steps.filter(({ id }) => id !== '2').every((step) => !('looping' in step))).toBe(true)
    expect(snapshot.errors).toEqual([])
  })

  it('two_identical_failures_leave_no_looping_mark', () => {
    const snapshot = failingRunSnapshot(2)
    expect(snapshot.steps.every((step) => !('looping' in step))).toBe(true)
    expect(snapshot.errors).toEqual([])
  })
})

// S8 (drift-e2e): the #262 re-run's second finding — the target checkout held no node_modules, so vitest
// could not resolve from the target itself; the 2026-12-14 comment on #240 raised it as a blocking
// request. The baseline fails when node_modules is absent from the target, naming it, so the finding is
// pinned rather than remembered. The sandbox repo is the target stand-in: a real git tree with no
// node_modules, as sandboxRepo builds it.
describe('the drift-e2e baseline on the re-run target', () => {
  it('missing_node_modules_in_the_target_fails_the_baseline', () => {
    const repo = sandboxRepo('daemon/src/main.ts')
    try {
      const baseline = baselineOf(repo.dir)
      expect(baseline.ok).toBe(false)
      expect(baseline.missing).toBe('node_modules')
    } finally {
      rmSync(repo.dir, { recursive: true, force: true })
    }
  })
})