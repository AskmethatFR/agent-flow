import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Before, Given, Then, When } from '@cucumber/cucumber'
import { startStep } from '@agent-flow/core/lifecycle'
import { openPanel, stepOf, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

type DriftWorld = PanelWorld & {
  issue: string
  steps: Record<string, unknown>[]
  requestsBefore: string | null
  // The row of the listed item's "Step: <id>" line in the To decide section.
  itemStepRow?: number
  // The XDG config home this scenario created, and the value it replaced.
  configHome: string
  configHomeBefore: string | undefined
}

const issue = '#216'

const STATUS_WORDS: Record<string, string> = { todo: 'Upcoming', in_progress: 'In progress', done: 'Done' }

const statusWordOf = (step: Record<string, unknown>): string => {
  if (step.origin === 'proposed' && step.status === 'todo') return 'Proposed · waiting for your approval'
  return STATUS_WORDS[String(step.status)] ?? String(step.status)
}

const planWith = (world: DriftWorld, steps: Record<string, unknown>[]): void => {
  world.issue = issue
  world.steps = steps
  writePlan(world, { issue, title: 'Proposed step drift', steps })
}

// The daemon reads the operator's standard step titles under XDG_CONFIG_HOME: each scenario of this
// feature points it at an empty folder of its own, so the developer's own config never leaks in.
Before({ tags: '@feature:proposed-step-drift' }, function (this: DriftWorld) {
  this.configHome = realpathSync(mkdtempSync(join(tmpdir(), 'standard-steps-')))
  this.configHomeBefore = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = this.configHome
})

After({ tags: '@feature:proposed-step-drift' }, function (this: DriftWorld) {
  if (this.configHomeBefore === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = this.configHomeBefore
  rmSync(this.configHome, { recursive: true, force: true })
})

const requestsOf = (world: DriftWorld): string | null => {
  const file = join(world.root, '.agent-flow', 'requests.jsonl')
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

// The rows of the "To decide" section: between its heading and the issue line of the plan below it.
const queueRows = (world: DriftWorld): string[] => {
  const start = world.texts.indexOf('To decide')
  const end = world.texts.indexOf(world.issue)
  assert.ok(start >= 0 && end > start, `no To decide section above the plan in ${JSON.stringify(world.texts)}`)
  // The section's own rows: on a wide screen the step detail column sits between them and the plan.
  return world.panel.textsIn('to-decide').slice(2)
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
    const attached = this.steps.find((candidate) => candidate.id === step)
    const kind = type === 'added_step' ? 'Added step' : type
    const title = String(attached?.title ?? step)
    assert.deepEqual(rows.slice(first, first + 2), [`${origin}: ${text}`, `${kind} · dev-a · ${title}`])
    this.itemStepRow = first + 1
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
  assert.ok(!rows.some((row) => row.startsWith('Added step ·')), JSON.stringify(rows))
  assert.deepEqual(rows, ['Nothing to decide.'])
})

Given('a plan with step {string} titled {string} done', function (this: DriftWorld, id: string, title: string) {
  planWith(this, [stepOf(id, title, 'done', '2026-12-10T09:00:00Z', '2026-12-10T09:30:00Z')])
})

// The step lifecycle itself restarts the done step, so the rework step is the one the plan writer records.
Given(
  'the step {string} is restarted and becomes the rework step {string} titled {string}',
  function (this: DriftWorld, id: string, reworkId: string, title: string) {
    const result = startStep(JSON.stringify({ issue, title: 'Proposed step drift', steps: this.steps }), id, '2026-12-10T10:00:00Z')
    assert.ok(result.accepted, JSON.stringify(result))
    const { steps } = JSON.parse(result.plan) as { steps: Record<string, unknown>[] }
    assert.deepEqual(steps.at(-1), { ...steps.at(-1), id: reworkId, title, origin: 'proposed' })
    planWith(this, steps)
  },
)

// The plan rail shows each step's title, then its status as the next text.
Then('the plan lists {string} and {string}', function (this: DriftWorld, first: string, second: string) {
  for (const id of [first, second]) {
    const step = this.steps.find((candidate) => candidate.id === id)
    assert.ok(step !== undefined, id)
    const at = this.texts.indexOf(String(step.title))
    assert.ok(at >= 0 && this.texts[at + 1] === statusWordOf(step), JSON.stringify(this.texts))
  }
})

Given('the plan of the recorded rerun, {}', function (this: DriftWorld, path: string) {
  const plan = JSON.parse(readFileSync(path, 'utf8')) as { issue: string; steps: Record<string, unknown>[] }
  this.issue = plan.issue
  this.steps = plan.steps
  writePlan(this, plan)
})

Given(
  'its steps {string} and {string} have the origin {string}',
  function (this: DriftWorld, first: string, second: string, origin: string) {
    for (const title of [first, second]) {
      assert.equal(this.steps.find((step) => step.title === title)?.origin, origin, title)
    }
  },
)

Given(
  "the host's list of standard step titles holds {string} and {string}",
  function (this: DriftWorld, first: string, second: string) {
    mkdirSync(join(this.configHome, 'agent-flow'))
    writeFileSync(join(this.configHome, 'agent-flow', 'standard-steps.json'), JSON.stringify({ titles: [first, second] }))
  },
)

Given(
  'a plan with steps {string} in progress and the proposed step {string} titled {string}',
  function (this: DriftWorld, current: string, proposed: string, title: string) {
    planWith(this, [
      stepOf(current, 'Wire the parser', 'in_progress', '2026-12-10T09:30:00Z'),
      { ...stepOf(proposed, title), origin: 'proposed' },
    ])
  },
)

// The rail rows of a step: from its title row up to the next step's title, the errors heading or the end.
const railRowsOf = (world: DriftWorld, id: string): string[] => {
  const rowOf = (step: Record<string, unknown>): number => world.texts.indexOf(String(step.title))
  const step = world.steps.find((candidate) => candidate.id === id)
  assert.ok(step, `no step ${id} in the plan`)
  const start = rowOf(step)
  assert.ok(start >= 0, `step ${id} not on the rail in ${JSON.stringify(world.texts)}`)
  const ends = [...world.steps.map(rowOf), world.texts.indexOf('Snapshot errors'), world.texts.length]
  const end = Math.min(...ends.filter((index) => index > start))
  return world.texts.slice(start + 1, end)
}

Then('the plan rail shows {string} with the mark {string}', function (this: DriftWorld, id: string, mark: string) {
  const rows = railRowsOf(this, id)
  assert.equal(rows.filter((row) => row === mark).length, 1, JSON.stringify(rows))
})

Then('the plan rail shows {string} with no mark', function (this: DriftWorld, id: string) {
  const rows = railRowsOf(this, id)
  assert.ok(!rows.includes('Proposed'), JSON.stringify(rows))
  assert.ok(!rows.includes('Looping'), JSON.stringify(rows))
})
