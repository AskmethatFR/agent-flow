import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { act } from 'react'
import { Given, Then, When } from '@cucumber/cucumber'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { openPanel, stepOf, writePlan, writeRequests, writeResponses } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const startedAt = '2026-11-02T09:00:00Z'

const stepTitles = { s4: 'Implement', s3: 'Open PR' } as const
type StepId = keyof typeof stepTitles
const isStepId = (value: string): value is StepId => value in stepTitles

const writeQueuePlan = (world: PanelWorld): void => {
  world.now = new Date('2026-11-02T12:00:00Z')
  writePlan(world, {
    issue: '#360',
    title: 'To decide glance',
    steps: [stepOf('s4', 'Implement', 'in_progress', startedAt)],
  })
}

const twoStepPlan = (): Record<string, unknown> => ({
  issue: '#360',
  title: 'To decide glance',
  steps: [
    stepOf('s4', stepTitles.s4, 'in_progress', startedAt),
    stepOf('s3', stepTitles.s3, 'todo'),
  ],
})

const writeTwoStepPlan = (world: PanelWorld): void => {
  world.now = new Date('2026-11-02T12:00:00Z')
  writePlan(world, twoStepPlan())
}

const requestLine = (id: string, at: string, text = `Question ${id}`, step = 's4'): Record<string, unknown> => ({
  id,
  at,
  step,
  role: 'dev-a',
  type: 'question',
  text,
  blocking: true,
})

const requestLines = (step: string, count: number): Record<string, unknown>[] =>
  Array.from({ length: count }, (_, index) =>
    requestLine(
      `r-${index + 1}`,
      new Date(Date.parse('2026-11-02T09:00:00Z') + index * 60_000).toISOString(),
      undefined,
      step,
    ),
  )

const writeQueue = (world: PanelWorld, count: number): void => {
  writeQueuePlan(world)
  writeRequests(world, requestLines('s4', count))
}

const badgeOf = (world: PanelWorld): string => {
  const section = world.panel.textsIn('to-decide')
  assert.equal(section[0], 'To decide', JSON.stringify(world.texts))
  return section[1] ?? ''
}

const styles = {
  amber: { backgroundColor: '#fa0', color: '#000' },
  muted: { backgroundColor: '#333', color: '#aaa' },
}

Given('a queue of {int} pending requests', function (this: PanelWorld, count: number): void {
  writeQueue(this, count)
})

Given('{int} pending requests, {int} listed and {int} omitted', function (this: PanelWorld, count: number, listed: number, omitted: number): void {
  assert.equal(count, listed + omitted, `inconsistent split ${count}, ${listed}, ${omitted}`)
  writeQueue(this, count)
})

Given('no pending request', function (this: PanelWorld): void {
  writeQueue(this, 0)
})

Given('a pending request waiting {int} minutes', function (this: PanelWorld, minutes: number): void {
  writeQueuePlan(this)
  const at = new Date((this.now as Date).getTime() - minutes * 60_000).toISOString()
  writeRequests(this, [requestLine('r-1', at)])
})

Given('a pending request whose raise time cannot be read', function (this: PanelWorld): void {
  writeQueuePlan(this)
  writeRequests(this, [requestLine('r-1', 'yesterday')])
})

Given(
  'a snapshot whose request is marked as a long wait and carries the label {string}',
  function (this: PanelWorld, label: string): void {
    writeQueuePlan(this)
    const now = this.now as Date
    const plan = JSON.stringify({
      issue: '#360',
      title: 'To decide glance',
      steps: [stepOf('s4', 'Implement', 'in_progress', startedAt)],
    })
    const snapshot = buildSnapshot({ plan }, now)
    const marked = {
      ...snapshot,
      queue: [
        {
          id: 'r-1',
          step: 's4',
          role: 'dev-a',
          type: 'question',
          text: 'Question r-1',
          options: [],
          blocking: false,
          waitingTime: { milliseconds: 5 * 60_000, label },
          longWait: true,
          origin: 'request' as const,
        },
      ],
      pendingTotal: 1,
    }
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: marked }) }
  },
)

Given(
  '2 pending requests {string} and {string} and the panel open',
  async function (this: PanelWorld, first: string, second: string): Promise<void> {
    writeQueuePlan(this)
    const at = '2026-11-02T10:00:00Z'
    writeRequests(this, [requestLine(first, at), requestLine(second, at)])
    await openPanel(this)
  },
)

Given(
  'pending requests {string} raised at {word} and {string} raised at {word}',
  function (this: PanelWorld, first: string, firstAt: string, second: string, secondAt: string): void {
    writeQueuePlan(this)
    writeRequests(this, [
      requestLine(first, `2026-11-02T${firstAt}:00Z`, first),
      requestLine(second, `2026-11-02T${secondAt}:00Z`, second),
    ])
  },
)

Then('the To decide badge shows {string}', function (this: PanelWorld, expected: string): void {
  assert.equal(badgeOf(this), expected, JSON.stringify(this.texts))
})

Then(
  'the To decide badge shows {string} in the {word} style',
  function (this: PanelWorld, expected: string, style: 'amber' | 'muted'): void {
    assert.equal(badgeOf(this), expected, JSON.stringify(this.texts))
    const expectedStyle = styles[style]
    assert.ok(expectedStyle !== undefined, `unknown style ${style}`)
    const rendered = this.panel.textPropsOf(expected).style as { backgroundColor?: string; color?: string }
    assert.equal(rendered.backgroundColor, expectedStyle.backgroundColor, JSON.stringify(this.texts))
    assert.equal(rendered.color, expectedStyle.color, JSON.stringify(this.texts))
  },
)

const waitColors = { plain: '#fff', amber: '#fa0' } as const

Then(
  'its waiting time shows {string} in the {word} style',
  function (this: PanelWorld, expected: string, style: 'plain' | 'amber'): void {
    const color = waitColors[style]
    assert.ok(color !== undefined, `unknown style ${style}`)
    assert.equal(this.panel.styleOf(expected)?.color, color, JSON.stringify(this.texts))
  },
)

Then('its waiting time {string} shows in the amber style', function (this: PanelWorld, expected: string): void {
  assert.equal(this.panel.styleOf(expected)?.color, waitColors.amber, JSON.stringify(this.texts))
})

Then('the request shows no waiting time', function (this: PanelWorld): void {
  const section = this.panel.textsIn('to-decide')
  const row = ['Request: Question r-1', 'Question · dev-a · Implement', 'Blocking']
  const at = section.indexOf('Request: Question r-1')
  assert.ok(at >= 0, JSON.stringify(section))
  assert.deepEqual(section.slice(at, at + row.length), row, JSON.stringify(section))
})

Then('nothing on it is amber because of a wait', function (this: PanelWorld): void {
  for (const text of this.panel.textsIn('to-decide')) {
    assert.notEqual(this.panel.styleOf(text)?.color, '#fa0', JSON.stringify(this.texts))
  }
})

Then(
  '"Requests not shown: {int}" still ends the section',
  function (this: PanelWorld, count: number): void {
    const section = this.panel.textsIn('to-decide')
    assert.equal(section.at(-1), `Requests not shown: ${count}`, JSON.stringify(this.texts))
  },
)

Then('the To decide rows show {string} before {string}', function (this: PanelWorld, first: string, second: string): void {
  const section = this.panel.textsIn('to-decide')
  const firstAt = section.indexOf(`Request: ${first}`)
  const secondAt = section.indexOf(`Request: ${second}`)
  assert.ok(firstAt >= 0 && secondAt >= 0, JSON.stringify(section))
  assert.ok(firstAt < secondAt, JSON.stringify(section))
})

Given(
  'step {string} has {int} pending requests and step {string} has none',
  function (this: PanelWorld, stepId: string, count: number, emptyStepId: string): void {
    assert.ok(isStepId(stepId), `unknown step ${stepId}`)
    assert.ok(isStepId(emptyStepId), `unknown step ${emptyStepId}`)
    writeTwoStepPlan(this)
    writeRequests(this, requestLines(stepId, count))
  },
)

Given('one pending request with no step', function (this: PanelWorld): void {
  writeTwoStepPlan(this)
  const featureDiff = [
    'diff --git a/f.feature b/f.feature',
    '--- a/f.feature',
    '+++ b/f.feature',
    '@@ -1,3 +1,3 @@',
    ' @scenario:S4',
    ' Scenario: s',
    '-  Then old',
    '+  Then new',
    '',
  ].join('\n')
  const snapshot = buildSnapshot({ plan: JSON.stringify(twoStepPlan()), featureDiff }, this.now as Date)
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

Given(
  'step {string} has {int} pending requests and the panel open',
  async function (this: PanelWorld, stepId: string, count: number): Promise<void> {
    assert.ok(isStepId(stepId), `unknown step ${stepId}`)
    writeTwoStepPlan(this)
    writeRequests(this, requestLines(stepId, count))
    await openPanel(this)
  },
)

When('an answer to one of them is written and the panel polls', async function (this: PanelWorld): Promise<void> {
  writeResponses(this, [{ id: 'r-1', at: '2026-11-02T11:00:00Z', answer: 'Use table A' }])
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.texts = this.panel.texts()
})

const pillsByStep = (world: PanelWorld): ReadonlyMap<string, string> => {
  const row = world.panel.textsIn('plan-steps-row')
  const positions = Object.entries(stepTitles)
    .map(([id, title]) => ({ id, title, at: row.indexOf(title) }))
    .filter(({ at }) => at >= 0)
    .sort((left, right) => left.at - right.at)
  const pills = new Map<string, string>()
  for (const [index, current] of positions.entries()) {
    const end = positions[index + 1]?.at ?? row.length
    const pill = row.slice(current.at, end).find((text) => text.endsWith(' to decide'))
    if (pill !== undefined) pills.set(current.id, pill)
  }
  return pills
}

const assertStepRowHas = (world: PanelWorld, stepId: string): StepId => {
  assert.ok(isStepId(stepId), `unknown step ${stepId}`)
  assert.ok(world.panel.textsIn('plan-steps-row').includes(stepTitles[stepId]), JSON.stringify(world.texts))
  return stepId
}

Then('step {string} shows the pill {string}', function (this: PanelWorld, stepId: string, expected: string): void {
  assertStepRowHas(this, stepId)
  assert.equal(pillsByStep(this).get(stepId), expected, JSON.stringify(this.texts))
})

Then('step {string} shows no pill', function (this: PanelWorld, stepId: string): void {
  assertStepRowHas(this, stepId)
  assert.equal(pillsByStep(this).has(stepId), false, JSON.stringify(this.texts))
})

Then('no step shows a pill', function (this: PanelWorld): void {
  assert.deepEqual([...pillsByStep(this).entries()], [], JSON.stringify(this.texts))
})
