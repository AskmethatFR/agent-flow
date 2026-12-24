import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { openPanel, stepOf, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const stepTitle = 'Implement'
const minute = 60_000

const planWith = (world: PanelWorld, step: Record<string, unknown>): void => {
  writePlan(world, { issue: '#19', title: 'Time spent', steps: [step] })
}

// The step's title and the status text right after it.
const rowOf = (world: PanelWorld): string[] => {
  const at = world.texts.indexOf(stepTitle)
  assert.ok(at >= 0, `no row for "${stepTitle}" in ${JSON.stringify(world.texts)}`)
  return world.texts.slice(at, at + 2)
}

Given('a step started 38 minutes ago and is still in progress', function (this: PanelWorld) {
  this.now = new Date('2026-11-02T12:00:00Z')
  const startedAt = new Date(this.now.getTime() - 38 * minute).toISOString()
  planWith(this, stepOf('s1', stepTitle, 'in_progress', startedAt))
})

Given('a step started at 10:00 and ended at 11:15', function (this: PanelWorld) {
  planWith(this, stepOf('s1', stepTitle, 'done', '2026-11-02T10:00:00Z', '2026-11-02T11:15:00Z'))
})

Given('a step with status {string}', function (this: PanelWorld, status: string) {
  planWith(this, stepOf('s1', stepTitle, status))
})

When('I open the panel', async function (this: PanelWorld) {
  await openPanel(this)
})

Then('the step shows {string} and is marked as current', function (this: PanelWorld, label: string) {
  assert.ok(this.texts.includes(label), `"${label}" not in ${JSON.stringify(this.texts)}`)
  assert.deepEqual(rowOf(this), [stepTitle, 'In progress'])
  assert.equal(this.texts.filter((text) => text === 'Current').length, 1, JSON.stringify(this.texts))
})

Then('the step shows {string} and is marked as done', function (this: PanelWorld, label: string) {
  assert.ok(this.texts.includes(label), `"${label}" not in ${JSON.stringify(this.texts)}`)
  assert.deepEqual(rowOf(this), [stepTitle, 'Done'])
  assert.ok(!this.texts.includes('Current'), JSON.stringify(this.texts))
})

Then('the step shows no time spent', function (this: PanelWorld) {
  assert.deepEqual(this.texts, ['No active issues.', 'To decide', '0 pending', 'Nothing to decide.', 'Agents', 'Dev A', 'Not started', '#19', 'Time spent', 'Nothing is waiting for you.', stepTitle, 'Upcoming'])
})
