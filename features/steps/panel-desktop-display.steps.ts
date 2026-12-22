import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import type { PanelWorld } from '../support/panel-host.ts'

type PanelDesktopWorld = PanelWorld & { count?: number }

const currentAt = 3

const stepTexts = (at: number): string[] => [`dev-${at}`, `Step ${at}`, 'Upcoming', `${at} min`]

Given('a plan with {int} steps and the layout is wide', function (this: PanelDesktopWorld, count: number): void {
  const steps = Array.from({ length: count }, (_, index) => ({
    id: `s${index + 1}`,
    title: `Step ${index + 1}`,
    role: `dev-${index + 1}`,
    status: 'todo',
    // The panel shows the role of an observed step.
    origin: 'observed',
    timeSpent: { milliseconds: 0, label: `${index + 1} min` },
    decisions: [],
    omittedDecisions: 0,
    facts: [],
    omittedFacts: 0,
    ranTool: false,
  }))
  const snapshot = {
    issue: '#338',
    title: 'Read the plan on a desktop',
    steps,
    currentStepId: `s${currentAt}`,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    errors: [],
  }
  this.count = count
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  this.compact = false
})

Then(
  'the {int} steps appear side by side in plan order, each with its role, title, status and time',
  function (this: PanelDesktopWorld, count: number): void {
    const expected = Array.from({ length: count }, (_, index) => stepTexts(index + 1))
    assert.equal(this.count, count)
    assert.deepEqual(
      this.texts.filter((text) => expected.some((group) => group.includes(text))),
      expected.flat(),
      JSON.stringify(this.texts),
    )
    assert.equal((this.panel.propsOf('plan-steps-row').style as { flexDirection?: string } | undefined)?.flexDirection, 'row')
  },
)

Then('the Current marker is on the current step only', function (this: PanelDesktopWorld): void {
  const markers = this.texts.flatMap((text, at) => (text === 'Current' ? [at] : []))
  assert.equal(markers.length, 1, JSON.stringify(this.texts))
  const [marker = -1] = markers
  const last = this.texts.indexOf(stepTexts(currentAt)[3] ?? '')
  assert.equal(marker, last + 1, JSON.stringify(this.texts))
})
