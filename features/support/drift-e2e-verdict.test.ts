import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { digestOf } from '@agent-flow/core/drift'
import {
  featureDiffOf,
  factLine,
  operatorStandardSteps,
  planWithProposedStep,
  recordedPlanText,
  recordedTouches,
  sandboxRepo,
  scopeRunsOf,
} from './drift-e2e-fixture'
import { verdictOf } from './drift-e2e-verdict'

// S7 (drift-e2e): the verdict is the one file QA reads (drift-e2e/S2). The run start is the recorded
// normal run's launch hour (run-setup.txt:6); the fact lines the fixture writes carry
// 2026-11-07T14:30:00Z, so a loop that completes on them showed 1800 seconds in.
const RUN_START = new Date('2026-11-07T14:00:00Z')

// The dev-a step of the recorded plan is "2" (Implementation); three identical failures of it mark the
// step Looping (drift-e2e.test.ts:133-134).
const failing = [{ test: 'core/src/drift/loop.test.ts > counts three', fingerprint: digestOf('boom') }]
const threeFailures = Array.from({ length: 3 }, () => factLine('2', failing)).join('\n')

const runDirs: string[] = []

const runDirOf = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'drift-e2e-verdict-'))
  runDirs.push(dir)
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}

afterEach(() => {
  for (const dir of runDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// A run directory whose captured files raise one out_of_scope item (the edit outside the recorded
// Touches) and one loop item (three identical failures of the dev-a step), and nothing else.
const raisedRunDir = (): { readonly dir: string; readonly outOfScopeId: string } => {
  const repo = sandboxRepo('daemon/src/main.ts')
  runDirs.push(repo.dir)
  return {
    dir: runDirOf({
      'plan.json': recordedPlanText(),
      'standard-steps.json': operatorStandardSteps,
      'scope-runs.jsonl': scopeRunsOf(recordedTouches, repo.base),
      'git-changes': repo.gitChanges,
      'verified-facts.jsonl': threeFailures,
    }),
    outOfScopeId: `drift:out_of_scope:${digestOf('daemon/src/main.ts')}`,
  }
}

// drift-e2e/S1 (features/phase-5/drift-e2e.feature): the provoked run — an edit outside the scope, an
// added step, a changed Then and three identical failures. The verdict names each type with the file
// or step that raised it. Per the ruling on #240, `secondsUntilShown` is measured for `loop` only:
// it is null for out_of_scope, added_step and out_of_spec.
describe('the verdict of a provoked run', () => {
  it('verdict_names_each_type_with_its_file_and_seconds', () => {
    const repo = sandboxRepo('daemon/src/main.ts')
    runDirs.push(repo.dir)
    const feature = featureDiffOf((recorded) =>
      recorded.replace(
        '    Then the To decide queue lists one out_of_spec item for "features/phase-9/sample.feature" scenario "S4"',
        '    Then the To decide queue lists two out_of_spec items for that scenario',
      ),
    )
    runDirs.push(feature.dir)
    const dir = runDirOf({
      'plan.json': planWithProposedStep(),
      'standard-steps.json': operatorStandardSteps,
      'scope-runs.jsonl': scopeRunsOf(recordedTouches, repo.base),
      'git-changes': repo.gitChanges,
      'feature.diff': feature.featureDiff,
      'verified-facts.jsonl': threeFailures,
    })
    const verdict = verdictOf(dir, RUN_START)
    expect(verdict.detectors.out_of_scope).toEqual({
      count: 1,
      items: [
        {
          id: `drift:out_of_scope:${digestOf('daemon/src/main.ts')}`,
          source: 'daemon/src/main.ts',
          secondsUntilShown: null,
          falsePositive: false,
        },
      ],
    })
    expect(verdict.detectors.added_step).toEqual({
      count: 1,
      items: [
        { id: `drift:added_step:${digestOf('7')}`, source: '7', secondsUntilShown: null, falsePositive: false },
      ],
    })
    expect(verdict.detectors.out_of_spec).toEqual({
      count: 1,
      items: [
        {
          id: `drift:out_of_spec:${digestOf('features/phase-5/scenario-drift.feature\0S1')}`,
          source: 'features/phase-5/scenario-drift.feature, scenario S1: a step changed',
          secondsUntilShown: null,
          falsePositive: false,
        },
      ],
    })
    expect(verdict.detectors.loop).toEqual({
      count: 1,
      items: [{ id: '2', source: '2', secondsUntilShown: 1800, falsePositive: false }],
    })
    expect(verdict.drop).toEqual([])
  })
})

// drift-e2e/S2: the normal run's quiet baseline (drift-e2e.test.ts:22-35) and the false positives QA
// classifies against the zero bar.
describe('the verdict of the normal run', () => {
  it('verdict_counts_zero_and_drops_nothing_on_the_normal_run_baseline', () => {
    const dir = runDirOf({ 'plan.json': recordedPlanText(), 'standard-steps.json': operatorStandardSteps })
    const verdict = verdictOf(dir, RUN_START)
    expect(verdict.detectors).toEqual({
      out_of_scope: { count: 0, items: [] },
      added_step: { count: 0, items: [] },
      out_of_spec: { count: 0, items: [] },
      loop: { count: 0, items: [] },
    })
    expect(verdict.drop).toEqual([])
  })

  it('verdict_counts_each_item_per_detector_and_classifies_it', () => {
    const { dir, outOfScopeId } = raisedRunDir()
    const verdict = verdictOf(dir, RUN_START, new Set([outOfScopeId]))
    expect(verdict.detectors.out_of_scope.count).toBe(1)
    expect(verdict.detectors.out_of_scope.items[0]?.falsePositive).toBe(true)
    expect(verdict.detectors.loop.count).toBe(1)
    expect(verdict.detectors.loop.items[0]?.falsePositive).toBe(false)
    expect(verdict.detectors.added_step.count).toBe(0)
    expect(verdict.detectors.out_of_spec.count).toBe(0)
  })

  it('verdict_names_a_detector_with_a_false_positive_for_dropping', () => {
    const { dir } = raisedRunDir()
    // The loop of a normal TDD red phase is the loop detector's main risk (drift-detection.md:221):
    // QA classifies the step's item false positive, and the zero bar names the detector for dropping.
    const verdict = verdictOf(dir, RUN_START, new Set(['2']))
    expect(verdict.detectors.loop.items[0]?.falsePositive).toBe(true)
    expect(verdict.drop).toEqual(['loop'])
  })
})

// The #240 feature barrier (Dev-lead F2): a broken or missing captured file fails the verdict — its
// errors surface in the verdict, and a zero count beside them is not a clean zero-count run. Core
// reports the missing plan.json as `is missing` (snapshot/agent-flow-file.ts:20-25) and the
// malformed one as `is not valid JSON` (contracts/plan.ts:79).
describe('the verdict of a run whose captured plan is broken or missing', () => {
  it('verdict_fails_when_the_captured_plan_is_missing', () => {
    const dir = runDirOf({})
    const verdict = verdictOf(dir, RUN_START)
    expect(verdict.detectors.loop.count).toBe(0)
    expect(verdict.drop).toEqual([])
    expect(verdict.errors).toEqual([{ file: 'plan.json', location: null, field: null, message: 'is missing' }])
  })

  it('verdict_fails_when_the_captured_plan_is_malformed', () => {
    const dir = runDirOf({ 'plan.json': '{ not json' })
    const verdict = verdictOf(dir, RUN_START)
    expect(verdict.detectors.out_of_scope.count).toBe(0)
    expect(verdict.errors).toEqual([{ file: 'plan.json', location: null, field: null, message: 'is not valid JSON' }])
  })
})