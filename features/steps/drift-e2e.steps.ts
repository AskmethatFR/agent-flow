import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { digestOf } from '@agent-flow/core/drift'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot } from '@agent-flow/core/snapshot'
import {
  featureDiffOf,
  factLine,
  operatorStandardSteps,
  planWithProposedStep,
  provokedRunSnapshot,
  recordedPlanText,
  recordedTouches,
  sandboxRepo,
  scopeRunsOf,
} from '../support/drift-e2e-fixture.ts'
import { DETECTORS, detectorsNamedOf, verdictOf } from '../support/drift-e2e-verdict.ts'
import type { Verdict, VerdictItem } from '../support/drift-e2e-verdict.ts'

// drift-e2e S1 and S2: the automatable halves of the feature. S1's detectable half provokes each drift
// type on the recorded run with the fixtures of drift-e2e-fixture.ts, the same assertions as the S2-S5
// describe blocks of drift-e2e.test.ts; S2's countable half reads the verdict helper's output over the
// recorded normal run's captured files. The live launch of issue #77 is the @manual S3 runbook.
type DriftE2EWorld = {
  // The clock after the recorded run ended (run-setup.txt:9), as drift-e2e.test.ts fixes it.
  now: Date
  // The recorded run's launch (run-setup.txt:6): the verdict's run start, as the verdict tests fix
  // theirs (drift-e2e-verdict.test.ts) — the run end only works as a run start by luck (Dev-lead F7).
  runStart: Date
  // The run directory holding the recorded normal run's captured files, for the verdict helper.
  runDir: string
  // S1: one provoked snapshot per drift type, the four the When step provokes in turn.
  provoked: {
    readonly outOfScope: Snapshot
    readonly addedStep: Snapshot
    readonly outOfSpec: Snapshot
    readonly looping: Snapshot
  }
  // S2: the verdict helper's output over the run directory.
  verdict: Verdict
}

// The recorded normal run of issue #77 as the verdict helper reads it: its captured files and nothing
// else, in a run directory of their own.
const prepareRun = (world: DriftE2EWorld): void => {
  world.now = new Date('2026-11-07T14:36:09Z')
  world.runStart = new Date('2026-11-07T14:00:15Z')
  world.runDir = realpathSync(mkdtempSync(join(tmpdir(), 'drift-e2e-run-')))
  writeFileSync(join(world.runDir, 'plan.json'), recordedPlanText())
  writeFileSync(join(world.runDir, 'standard-steps.json'), operatorStandardSteps)
}

// S2's countable half: the rule the drop assertion rests on — a detector is named for dropping exactly
// when one of its items is a false positive.
export const flaggedItemsOf = (verdict: Verdict): readonly VerdictItem[] =>
  DETECTORS.flatMap((detector) => verdict.detectors[detector].items.filter(({ falsePositive }) => falsePositive))

Given("the recorded normal run of issue #77 with the operator's standard steps", function (this: DriftE2EWorld) {
  prepareRun(this)
})

Given('the recorded normal run of issue #77 with no provocation', function (this: DriftE2EWorld) {
  prepareRun(this)
})

// S1's detectable half: the four provocations of drift-e2e.test.ts's S2-S5 describe blocks, one
// provoked snapshot each, on the recorded plan with the operator's standard steps.
When(
  'QA provokes in turn an edit outside the scope, an added step, a changed Then in an existing scenario, and three identical test failures',
  function (this: DriftE2EWorld) {
    const outOfScope = (() => {
      // S2: one edited file outside the recorded scope, listed once, issue-level, naming the file.
      const repo = sandboxRepo('daemon/src/main.ts')
      try {
        return provokedRunSnapshot(this.now, {
          scopeRuns: scopeRunsOf(recordedTouches, repo.base),
          gitChanges: repo.gitChanges,
        })
      } finally {
        rmSync(repo.dir, { recursive: true, force: true })
      }
    })()
    const addedStep = buildSnapshot({ plan: planWithProposedStep(), standardSteps: operatorStandardSteps }, this.now)
    const outOfSpec = (() => {
      // S4: one Then line of the recorded scenario-drift feature changes in the worktree.
      const sandbox = featureDiffOf((recorded) =>
        recorded.replace(
          '    Then the To decide queue lists one out_of_spec item for "features/phase-9/sample.feature" scenario "S4"',
          '    Then the To decide queue lists two out_of_spec items for that scenario',
        ),
      )
      try {
        return buildSnapshot(
          { plan: recordedPlanText(), standardSteps: operatorStandardSteps, featureDiff: sandbox.featureDiff },
          this.now,
        )
      } finally {
        rmSync(sandbox.dir, { recursive: true, force: true })
      }
    })()
    // S5: three captured runs of step "2" with the same failing test and fingerprint mark it Looping.
    const failing = [{ test: 'core/src/drift/loop.test.ts > counts three', fingerprint: digestOf('boom') }]
    const looping = buildSnapshot(
      {
        plan: recordedPlanText(),
        standardSteps: operatorStandardSteps,
        verifiedFacts: {
          entries: Array.from({ length: 3 }, () => ({ step: '2', text: factLine('2', failing) })),
          unattached: [],
          errors: [],
        },
      },
      this.now,
    )
    this.provoked = { outOfScope, addedStep, outOfSpec, looping }
  },
)

Then(
  'the To decide queue shows one item of each of the types out_of_scope, added_step and out_of_spec',
  function (this: DriftE2EWorld) {
    // S2-S4: each provoked run lists exactly one item, of its own type and detected, and no error.
    assert.deepEqual(this.provoked.outOfScope.queue.map(({ type }) => type), ['out_of_scope'])
    assert.deepEqual(this.provoked.addedStep.queue.map(({ type }) => type), ['added_step'])
    assert.deepEqual(this.provoked.outOfSpec.queue.map(({ type }) => type), ['out_of_spec'])
    for (const snapshot of [this.provoked.outOfScope, this.provoked.addedStep, this.provoked.outOfSpec]) {
      assert.equal(snapshot.errors.length, 0)
      assert.ok(snapshot.queue.every(({ origin }) => origin === 'detected'))
    }
  },
)

Then('the plan rail marks the step "Looping"', function (this: DriftE2EWorld) {
  // S5: step "2" of the recorded plan carries the looping mark; the other steps carry none.
  const steps = this.provoked.looping.steps
  assert.equal(steps.find(({ id }) => id === '2')?.looping, true)
  assert.ok(steps.filter(({ id }) => id !== '2').every((step) => !('looping' in step)))
  assert.equal(this.provoked.looping.errors.length, 0)
})

Then(
  'the evidence names each type and the file or step that provoked it',
  function (this: DriftE2EWorld) {
    // S2-S4: each item names what provoked it — the edited file, the proposed step, the changed line.
    const [outOfScope] = this.provoked.outOfScope.queue
    assert.equal(outOfScope?.step, null)
    assert.equal(outOfScope?.text, 'daemon/src/main.ts')
    const proposed = (JSON.parse(planWithProposedStep()) as { steps: readonly { id: string; title: string }[] }).steps.at(-1)
    const [addedStep] = this.provoked.addedStep.queue
    assert.equal(addedStep?.step, proposed?.id)
    assert.equal(addedStep?.text, proposed?.title)
    const [outOfSpec] = this.provoked.outOfSpec.queue
    assert.equal(outOfSpec?.text, 'features/phase-5/scenario-drift.feature, scenario S1: a step changed')
  },
)

When('QA counts the items the queue and the plan rail raised during the run', function (this: DriftE2EWorld) {
  // S2's countable half: the verdict helper reads the run directory and counts every detector, from
  // the run's launch (run-setup.txt:6), not its end (Dev-lead F7).
  this.verdict = verdictOf(this.runDir, this.runStart)
})

Then(
  'the evidence lists the items raised per detector, each classified as false positive or not',
  function (this: DriftE2EWorld) {
    // A verdict carrying errors is a failed verdict, not a clean zero-count run (the #240 barrier,
    // Dev-lead F2): the recorded normal run's captured files are complete, so no error may surface.
    assert.equal(this.verdict.errors.length, 0)
    // Every detector lists its items, the count matching the list, each item carrying its
    // false-positive classification; the recorded normal run is the quiet baseline and raises none.
    for (const detector of DETECTORS) {
      const { count, items } = this.verdict.detectors[detector]
      assert.equal(count, items.length, detector)
      for (const item of items) assert.equal(typeof item.falsePositive, 'boolean')
      assert.equal(count, 0, detector)
    }
  },
)

Then(
  'a detector with any false positive is named for dropping, the bar being zero flagged items on normal runs',
  function (this: DriftE2EWorld) {
    // A detector is named for dropping exactly when one of its items is a false positive — the rule
    // the verdict helper itself computes `drop` with (Dev-lead F7); the normal run flags nothing, so
    // no detector is named and the zero bar holds.
    assert.deepEqual(this.verdict.drop, detectorsNamedOf(this.verdict.detectors))
    assert.deepEqual(flaggedItemsOf(this.verdict), [])
  },
)

// Only the run directory this scenario's Given created; the sandbox repos of the S1 When remove theirs
// inside their steps, as drift-e2e.test.ts does.
After({ tags: '@feature:drift-e2e' }, function (this: DriftE2EWorld) {
  if (this.runDir !== undefined) rmSync(this.runDir, { recursive: true, force: true })
})