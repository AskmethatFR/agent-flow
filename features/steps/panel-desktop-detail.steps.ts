import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { selectStep } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'
import { openPanel } from '../support/panel-host.ts'

const decisionTitle = 'Use SQLite'
const factLabel = 'Mutation score 92%'
const selectedRow = 'Step 1 (todo)'
const otherRow = 'Step 2 (todo)'

Given('a step with one decision and one verified fact, and the layout is wide', function (this: PanelWorld): void {
  const stepOf = (at: number, withDetail: boolean) => ({
    id: `s${at}`,
    title: `Step ${at}`,
    role: 'dev-a',
    status: 'todo',
    origin: 'planned',
    timeSpent: null,
    decisions: withDetail
      ? [{ at: '2026-10-22T10:00:00Z', step: `s${at}`, role: 'dev-a', kind: 'decision', title: decisionTitle, why: 'because it is local', rejected: [], confidence: 'high' }]
      : [],
    omittedDecisions: 0,
    facts: withDetail ? [{ origin: 'verified', source: 'stryker', label: factLabel }] : [],
    omittedFacts: 0,
    ranTool: false,
  })
  const snapshot = {
    issue: '#338',
    title: 'Read the plan on a desktop',
    steps: [stepOf(1, true), stepOf(2, false)],
    currentStepId: null,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    errors: [],
  }
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  this.compact = false
})

When('the operator selects the step', async function (this: PanelWorld): Promise<void> {
  await openPanel(this)
  await selectStep(this, selectedRow)
})

Then(
  'the decision and the fact show in the detail column beside the To decide column',
  function (this: PanelWorld): void {
    const detail = this.panel.textsIn('step-detail')
    assert.ok(detail.includes(decisionTitle), JSON.stringify(this.texts))
    assert.ok(detail.includes(factLabel), JSON.stringify(this.texts))
    const columns = this.panel.propsOf('panel-columns').style as { flexDirection?: string }
    assert.ok(String(columns.flexDirection).startsWith('row'), JSON.stringify(columns))
  },
)

Then('the steps stay in their row', function (this: PanelWorld): void {
  const row = this.panel.textsIn('plan-steps-row')
  assert.ok(row.includes(selectedRow) && row.includes(otherRow), JSON.stringify(row))
  assert.equal(row.includes(decisionTitle) || row.includes(factLabel), false, JSON.stringify(row))
  assert.equal((this.panel.propsOf('plan-steps-row').style as { flexDirection?: string } | undefined)?.flexDirection, 'row')
})
