import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createGetSnapshot } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { openPanel, selectStep, stepOf, writePlan } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'
import { passingCiOf } from './passing-ci'

type ContradictedWorld = PanelWorld & {
  factsHome?: string
  runLabel?: string
  tool?: string
}

type TestCounts = { readonly passed: number; readonly total: number; readonly failedSuites: number }

const stepTitle = 'Design'
const secondStepTitle = 'Implement'
const runs: Readonly<Record<string, TestCounts>> = {
  '3 of 5 passed': { passed: 3, total: 5, failedSuites: 1 },
  '5 of 5 passed': { passed: 5, total: 5, failedSuites: 0 },
  '5 of 5 passed, run failed': { passed: 5, total: 5, failedSuites: 1 },
  '2 of 4 passed': { passed: 2, total: 4, failedSuites: 0 },
}

const testLine = (tool: string, step: string | null, counts: TestCounts, at = '2026-12-01T12:00:00.000Z'): string =>
  JSON.stringify({
    at,
    tool,
    step,
    attachment: step === null ? 'unattached' : 'role',
    role: step === null ? null : 'dev-a',
    roleFrom: step === null ? null : 'agent',
    ...counts,
  })

const strykerLine = (): string =>
  JSON.stringify({
    at: '2026-12-01T12:00:00.000Z',
    tool: 'stryker',
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    detected: 8,
    surviving: 2,
  })

const prepare = (
  world: ContradictedWorld,
  status: string,
  lines: readonly string[],
  steps?: readonly Record<string, unknown>[],
): void => {
  writePlan(world, { issue: '#367', title: 'Contradicted claims', steps: steps ?? [stepOf('s1', stepTitle, status)] })
  world.expectedStep = stepTitle
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'step-contradicted-home-')))
  world.factsHome = home
  if (lines.length > 0) {
    const text = `${lines.join('\n')}\n`
    writeFileSync(join(world.root, '.agent-flow', 'verified-facts.jsonl'), text)
    const record = join(
      home,
      '.local/state/agent-flow/worktrees',
      createHash('sha256').update(realpathSync(world.root)).digest('hex'),
      'verified-facts.jsonl',
    )
    mkdirSync(join(record, '..'), { recursive: true })
    writeFileSync(record, text)
  }
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date('2026-12-01T12:01:00.000Z'),
    ciStatus: passingCiOf('678b2c7355d66c094c072c5dcc2cb8ec26d70c68'),
    home,
  })
  const snapshot: Handler = (input, { paseo }) =>
    getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
  world.daemon = { [getSnapshotRpc.name]: snapshot }
}

After({ tags: '@feature:step-contradicted-claim' }, function (this: ContradictedWorld) {
  if (this.factsHome !== undefined) rmSync(this.factsHome, { recursive: true, force: true })
})

Given(/^a step marked done whose latest (\S+) run read "([^"]+)"$/, function (this: ContradictedWorld, tool: string, run: string) {
  const counts = runs[run]
  assert.ok(counts !== undefined, `unknown run ${run}`)
  prepare(this, 'done', [testLine(tool, 's1', counts)])
  this.runLabel = run
  this.tool = tool
})

Given('a step still in progress whose latest vitest run failed', function (this: ContradictedWorld) {
  prepare(this, 'in_progress', [testLine('vitest', 's1', runs['3 of 5 passed'] as TestCounts)])
})

Given('a step marked done whose latest vitest run passed', function (this: ContradictedWorld) {
  prepare(this, 'done', [testLine('vitest', 's1', runs['5 of 5 passed'] as TestCounts)])
})

Given('a step marked done whose vitest run failed and whose next vitest run passed', function (this: ContradictedWorld) {
  prepare(this, 'done', [
    testLine('vitest', 's1', runs['3 of 5 passed'] as TestCounts),
    testLine('vitest', 's1', runs['5 of 5 passed'] as TestCounts, '2026-12-01T12:01:00.000Z'),
  ])
})

Given('a step marked done whose latest vitest run failed and whose later cucumber-js run passed', function (this: ContradictedWorld) {
  prepare(this, 'done', [
    testLine('vitest', 's1', runs['3 of 5 passed'] as TestCounts),
    testLine('cucumber-js', 's1', runs['5 of 5 passed'] as TestCounts, '2026-12-01T12:01:00.000Z'),
  ])
})

Given('a step marked done that ran no tool', function (this: ContradictedWorld) {
  prepare(this, 'done', [])
})

Given('a step marked done whose only run is a Stryker run with survivors', function (this: ContradictedWorld) {
  prepare(this, 'done', [strykerLine()])
})

Given('a failed vitest run that matched no step, and a step marked done', function (this: ContradictedWorld) {
  prepare(this, 'done', [testLine('vitest', null, runs['3 of 5 passed'] as TestCounts)])
})

Given('a plan with two steps marked done, only one with a failed latest run', function (this: ContradictedWorld) {
  prepare(this, 'done', [testLine('vitest', 's1', runs['3 of 5 passed'] as TestCounts)], [
    stepOf('s1', stepTitle, 'done'),
    stepOf('s2', secondStepTitle, 'done'),
  ])
})

When('the operator selects the step in the Agent Flow panel', async function (this: ContradictedWorld) {
  await openPanel(this)
  await selectStep(this, stepTitle)
})

Then(
  /^the step detail shows a Contradicted fact "([^"]+)" with source (\S+)$/,
  function (this: ContradictedWorld, label: string, source: string) {
    const detail = this.panel.textsIn('step-detail')
    const start = detail.indexOf('Contradicted')
    assert.ok(start >= 0, JSON.stringify(detail))
    assert.deepEqual(detail.slice(start, start + 3), ['Contradicted', label, `Source: ${source}`])
  },
)

Then("the run's own Verified fact still shows", function (this: ContradictedWorld) {
  const label = this.runLabel
  const tool = this.tool
  assert.ok(label !== undefined && tool !== undefined)
  const detail = this.panel.textsIn('step-detail')
  const start = detail.indexOf('Verified')
  assert.ok(start >= 0, JSON.stringify(detail))
  assert.deepEqual(detail.slice(start, start + 3), ['Verified', label, `Source: ${tool}`])
})

Then('the step detail shows no Contradicted fact', function (this: ContradictedWorld) {
  assert.equal(this.panel.textsIn('step-detail').includes('Contradicted'), false)
})

Then('{string} shows on the contradicted step and on no other step', function (this: ContradictedWorld, mark: string) {
  const row = this.panel.textsIn('plan-steps-row')
  const contradictedAt = row.indexOf(stepTitle)
  const otherAt = row.indexOf(secondStepTitle)
  const markAt = row.indexOf(mark)
  assert.ok(contradictedAt >= 0 && otherAt >= 0 && markAt > contradictedAt && markAt < otherAt, JSON.stringify(row))
  assert.equal(row.filter((text) => text === mark).length, 1, JSON.stringify(row))
})

Then('the step detail shows one Contradicted fact, with source vitest', function (this: ContradictedWorld) {
  const detail = this.panel.textsIn('step-detail')
  const start = detail.indexOf('Contradicted')
  assert.ok(start >= 0, JSON.stringify(detail))
  assert.deepEqual(detail.slice(start, start + 3), [
    'Contradicted',
    'Marked done, but the latest run failed: 3 of 5 passed',
    'Source: vitest',
  ])
  assert.equal(detail.filter((text) => text === 'Contradicted').length, 1)
})
