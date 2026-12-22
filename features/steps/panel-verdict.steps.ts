import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { stepOf, writePlan, writeRequests } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const STARTED_AT = '2026-10-22T10:00:00Z'

const writeCurrentPlan = (world: PanelWorld, count: number, current: number, title: string, minutes: number): void => {
  const steps = Array.from({ length: count }, (_, index) =>
    index === current - 1
      ? stepOf(`s${index + 1}`, title, 'in_progress', STARTED_AT)
      : stepOf(`s${index + 1}`, `Step ${index + 1}`),
  )
  writePlan(world, { issue: '#358', title: 'Read the verdict', steps })
  world.now = new Date(Date.parse(STARTED_AT) + minutes * 60_000)
}

Given(
  'a plan of {int} steps whose {int}th, {string}, is in progress for {int} min',
  function (this: PanelWorld, count: number, current: number, title: string, minutes: number): void {
    writeCurrentPlan(this, count, current, title, minutes)
  },
)

Given('{int} pending requests, the oldest waiting {int} min', function (this: PanelWorld, count: number, wait: number): void {
  writeCurrentPlan(this, 7, 4, 'Implementation', 38)
  const at = new Date(Date.parse(STARTED_AT) + (38 - wait) * 60_000).toISOString()
  writeRequests(
    this,
    Array.from({ length: count }, (_, index) => ({
      id: `r-${index + 1}`,
      at,
      step: 's4',
      role: 'dev-a',
      type: 'question',
      text: `Question ${index + 1}`,
      blocking: true,
    })),
  )
})

Given('a plan with no pending request', function (this: PanelWorld): void {
  writeCurrentPlan(this, 7, 4, 'Implementation', 38)
})

Then('the verdict reads {string}', function (this: PanelWorld, expected: string): void {
  const [verdict = ''] = this.panel.textsIn('panel-verdict')
  assert.ok(verdict.startsWith(expected), `missing ${expected} in ${JSON.stringify(this.texts)}`)
})

Then('the verdict ends with {string}', function (this: PanelWorld, expected: string): void {
  const [verdict = ''] = this.panel.textsIn('panel-verdict')
  assert.ok(verdict.endsWith(expected), `missing ${expected} in ${JSON.stringify(this.texts)}`)
})

const STATUS_STEP_TITLE = 'Status step'

const statusReplyOf = (situation: string): unknown => {
  const situations: Record<
    string,
    { status: string; origin: string; facts?: { origin: string; source: string; label: string }[] }
  > = {
    'not started': { status: 'todo', origin: 'planned' },
    'in progress': { status: 'in_progress', origin: 'planned' },
    'done with no verified fact': { status: 'done', origin: 'planned' },
    'done with a verified fact': {
      status: 'done',
      origin: 'planned',
      facts: [{ origin: 'verified', source: 'vitest', label: '3 of 3 passed' }],
    },
    'proposed by an agent': { status: 'todo', origin: 'proposed' },
  }
  const selected = situations[situation]
  assert.ok(selected, `unknown step situation ${situation}`)
  const facts = selected.facts ?? []
  return {
    kind: 'snapshot',
    snapshot: {
      issue: '#361',
      title: 'Status words',
      steps: [
        {
          id: 's1',
          title: STATUS_STEP_TITLE,
          role: 'dev-a',
          status: selected.status,
          origin: selected.origin,
          timeSpent: null,
          decisions: [],
          omittedDecisions: 0,
          facts,
          omittedFacts: 0,
          ranTool: facts.some((fact) => fact.origin === 'verified'),
        },
      ],
      currentStepId: selected.status === 'in_progress' ? 's1' : null,
      currentAgent: null,
      ci: null,
      unattachedFacts: [],
      omittedUnattachedFacts: 0,
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: false,
      errors: [],
    },
  }
}

Given(/^a step that is (.+)$/, function (this: PanelWorld, situation: string): void {
  const reply = statusReplyOf(situation)
  this.daemon = { ...this.daemon, [getSnapshotRpc.name]: async () => reply }
})

Then(
  'the step shows {string} and never {string} or {string}',
  function (this: PanelWorld, expected: string, firstRawStatus: string, secondRawStatus: string): void {
    const titleAt = this.texts.indexOf(STATUS_STEP_TITLE)
    assert.ok(titleAt >= 0, `missing ${STATUS_STEP_TITLE} in ${JSON.stringify(this.texts)}`)
    assert.equal(this.texts[titleAt + 1], expected, JSON.stringify(this.texts))
    for (const rawStatus of [firstRawStatus, secondRawStatus]) {
      assert.ok(!this.texts.includes(rawStatus), `${rawStatus} shown in ${JSON.stringify(this.texts)}`)
    }
  },
)
