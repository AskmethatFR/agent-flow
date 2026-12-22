import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { openPanel, selectStep } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const issue = '#338'
const currentTitle = 'Wire the parser'
const otherTitle = 'Write the parser'
const currentDecision = 'Stream the input'
const otherDecision = 'Use zod'

const stepOf = (id: string, title: string, status: string, decision: string | null) => ({
  id,
  title,
  role: 'dev-a',
  status,
  origin: 'planned',
  timeSpent: null,
  decisions:
    decision === null
      ? []
      : [{ at: '2026-10-22T10:00:00Z', step: id, role: 'dev-a', kind: 'decision', title: decision, why: `because ${decision}`, rejected: [], confidence: 'high' }],
  omittedDecisions: 0,
  facts: [],
  omittedFacts: 0,
  ranTool: false,
})

const answerWith = (world: PanelWorld, steps: readonly unknown[], currentStepId: string | null): void => {
  const snapshot = {
    issue,
    title: 'Read the plan on a desktop',
    steps,
    currentStepId,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    errors: [],
  }
  world.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
}

const expandedOf = (world: PanelWorld, title: string): unknown => world.panel.pressablePropsOf(title).accessibilityState

Given(
  'a plan with a titled step and a step with a blank title, and the layout is wide',
  function (this: PanelWorld): void {
    answerWith(this, [stepOf('s1', 'Design', 'done', null), stepOf('s2', '   ', 'todo', null)], null)
    this.compact = false
  },
)

Then('each step shows its title, then its status, as two texts', function (this: PanelWorld): void {
  const row = this.panel.textsIn('plan-steps-row')
  assert.deepEqual(row.slice(0, 2), ['Design', 'Done'], JSON.stringify(row))
  assert.equal(this.texts.some((text) => text.includes('(')), false, JSON.stringify(this.texts))
})

Then('the step with a blank title shows {string}', function (this: PanelWorld, title: string): void {
  const row = this.panel.textsIn('plan-steps-row')
  assert.deepEqual(row.slice(2), [title, 'Upcoming'], JSON.stringify(row))
})

Given(
  'a plan whose current step and another step each have a decision, and the layout is {word}',
  function (this: PanelWorld, layout: string): void {
    answerWith(
      this,
      [stepOf('s1', otherTitle, 'done', otherDecision), stepOf('s2', currentTitle, 'in_progress', currentDecision)],
      's2',
    )
    this.compact = layout === 'compact'
  },
)

Then('the detail column shows the decision of the current step', function (this: PanelWorld): void {
  const detail = this.panel.textsIn('step-detail')
  assert.ok(detail.includes(currentDecision) && !detail.includes(otherDecision), JSON.stringify(this.texts))
  assert.deepEqual(expandedOf(this, currentTitle), { expanded: true })
  assert.deepEqual(expandedOf(this, otherTitle), { expanded: false })
})

When('the operator presses the other step', async function (this: PanelWorld): Promise<void> {
  await openPanel(this)
  await selectStep(this, otherTitle)
})

Then('the detail column shows the decision of the other step only', function (this: PanelWorld): void {
  const detail = this.panel.textsIn('step-detail')
  assert.ok(detail.includes(otherDecision) && !detail.includes(currentDecision), JSON.stringify(this.texts))
  assert.deepEqual(expandedOf(this, otherTitle), { expanded: true })
  assert.deepEqual(expandedOf(this, currentTitle), { expanded: false })
})

Then('no step detail shows', function (this: PanelWorld): void {
  assert.equal(this.texts.includes(currentDecision) || this.texts.includes(otherDecision), false, JSON.stringify(this.texts))
  assert.deepEqual(expandedOf(this, currentTitle), { expanded: false })
  assert.deepEqual(expandedOf(this, otherTitle), { expanded: false })
})

// A column-reverse stack draws its last child on top: the plan block, which ends with the steps row.
Then(
  'the steps row sits above the detail column and the To decide column, side by side',
  function (this: PanelWorld): void {
    const stack = this.panel.textsIn('plan-layout')
    const row = this.panel.textsIn('plan-steps-row')
    assert.equal((this.panel.propsOf('plan-layout').style as { flexDirection?: string }).flexDirection, 'column-reverse')
    assert.ok(row.length > 0, JSON.stringify(this.texts))
    assert.deepEqual(stack.slice(-row.length), row, JSON.stringify(stack))
    const columns = this.panel.textsIn('panel-columns')
    assert.ok(columns.includes('To decide') && columns.includes(otherDecision), JSON.stringify(columns))
    assert.equal(columns.includes(currentTitle) || columns.includes(otherTitle), false, JSON.stringify(columns))
    const direction = (this.panel.propsOf('panel-columns').style as { flexDirection?: string }).flexDirection
    assert.ok(String(direction).startsWith('row'), String(direction))
  },
)

Then('To decide comes before the plan in reading order', function (this: PanelWorld): void {
  const toDecideAt = this.texts.indexOf('To decide')
  assert.ok(toDecideAt >= 0, JSON.stringify(this.texts))
  for (const plan of [issue, otherTitle, currentTitle]) {
    assert.ok(this.texts.indexOf(plan) > toDecideAt, JSON.stringify(this.texts))
  }
})
