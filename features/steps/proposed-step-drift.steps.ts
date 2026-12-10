import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Given, Then, When } from '@cucumber/cucumber'
import { openPanel, stepOf, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

type DriftWorld = PanelWorld & {
  steps: Record<string, unknown>[]
  requestsBefore: string | null
  // The row of the listed item's "Step: <id>" line in the To decide section.
  itemStepRow?: number
}

const issue = '#216'

const planWith = (world: DriftWorld, steps: Record<string, unknown>[]): void => {
  world.steps = steps
  writePlan(world, { issue, title: 'Proposed step drift', steps })
}

const requestsOf = (world: DriftWorld): string | null => {
  const file = join(world.root, '.agent-flow', 'requests.jsonl')
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

// The rows of the "To decide" section: between its heading and the issue line of the plan below it.
const queueRows = (world: DriftWorld): string[] => {
  const start = world.texts.indexOf('To decide')
  const end = world.texts.indexOf(issue)
  assert.ok(start >= 0 && end > start, `no To decide section above the plan in ${JSON.stringify(world.texts)}`)
  return world.texts.slice(start + 1, end)
}

Given('a plan with steps {string} done and {string} in progress', function (this: DriftWorld, done: string, current: string) {
  planWith(this, [
    stepOf(done, 'Write the parser', 'done', '2026-12-10T09:00:00Z', '2026-12-10T09:30:00Z'),
    stepOf(current, 'Wire the parser', 'in_progress', '2026-12-10T09:30:00Z'),
  ])
})

Given(
  'the agent adds the step {string} with the title {string} as proposed',
  function (this: DriftWorld, id: string, title: string) {
    planWith(this, [...this.steps, { ...stepOf(id, title), origin: 'proposed' }])
  },
)

Given(
  'a plan with steps {string} done, {string} in progress and {string} todo, all seeded with the plan',
  function (this: DriftWorld, done: string, current: string, todo: string) {
    planWith(this, [
      stepOf(done, 'Write the parser', 'done', '2026-12-10T09:00:00Z', '2026-12-10T09:30:00Z'),
      stepOf(current, 'Wire the parser', 'in_progress', '2026-12-10T09:30:00Z'),
      stepOf(todo, 'Refactor the logger'),
    ])
  },
)

When('the panel polls the snapshot', async function (this: DriftWorld) {
  this.requestsBefore = requestsOf(this)
  await openPanel(this)
})

Then(
  'the To decide queue lists {string} with type {string}, origin {string} and step {string}',
  function (this: DriftWorld, text: string, type: string, origin: string, step: string) {
    const rows = queueRows(this)
    const first = rows.indexOf(`${origin}: ${text}`)
    assert.ok(first >= 0, JSON.stringify(rows))
    assert.deepEqual(rows.slice(first, first + 3), [`${origin}: ${text}`, `Type: ${type}`, `Step: ${step}`])
    this.itemStepRow = first + 2
  },
)

// The options follow the item's Step row; the item's last row is its answer form's send button, so a
// third option would leave more rows than the two options and that button.
Then('the item offers the options {string} and {string}', function (this: DriftWorld, first: string, second: string) {
  const rows = queueRows(this)
  const stepRow = this.itemStepRow
  assert.ok(stepRow !== undefined, 'no item listed by a preceding step')
  assert.deepEqual(rows.slice(stepRow + 1, stepRow + 3), [first, second], JSON.stringify(rows))
  assert.equal(rows.length, stepRow + 4, JSON.stringify(rows))
})

Then('requests.jsonl is unchanged', function (this: DriftWorld) {
  assert.equal(requestsOf(this), this.requestsBefore)
})

Then('the To decide queue lists no added_step item', function (this: DriftWorld) {
  const rows = queueRows(this)
  assert.ok(!rows.includes('Type: added_step'), JSON.stringify(rows))
  assert.deepEqual(rows, ['Nothing to decide.'])
})
