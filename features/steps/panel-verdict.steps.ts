import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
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
