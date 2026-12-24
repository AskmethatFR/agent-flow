import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { act } from 'react'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Given, Then, When } from '@cucumber/cucumber'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { stepOf, writePlan, writeRequests, writeResponses } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

// A line of requests.jsonl: a request object, or raw text that is not a request.
type Line = Record<string, unknown> | string
export type QueueWorld = PanelWorld & { requests?: Line[] }

const issue = '#178'
const minute = 60_000

export const requestOf = (id: string, type: string, step: string, text: string, at: string): Record<string, unknown> => ({
  id,
  at,
  step,
  role: 'dev-a',
  type,
  text,
  blocking: true,
})

export const raise = (world: QueueWorld, request: Line): void => {
  world.requests = [...(world.requests ?? []), request]
  writeRequests(world, world.requests)
}

// The rows of the "To decide" section: between its heading and the issue line of the plan below it.
export const queueTexts = (world: PanelWorld): string[] => {
  const start = world.texts.indexOf('To decide')
  assert.ok(start >= 0, `no To decide section in ${JSON.stringify(world.texts)}`)
  const end = world.texts.indexOf(issue)
  assert.ok(end > start, `no plan below the queue in ${JSON.stringify(world.texts)}`)
  // The section's own rows: on a wide screen the step detail column sits between them and the plan.
  return world.panel.textsIn('to-decide').slice(world.panel.textsIn('to-decide-heading').length)
}

// The request texts of the queue, in the order shown: the rows labelled "Request: ", label removed.
// Each request raised by id carries the text "Request <id>"; "Requests not shown: N" and the other rows carry no such label.
export const requestLabel = 'Request: '
const requestTexts = (world: PanelWorld): string[] =>
  queueTexts(world)
    .filter((row) => row.startsWith(requestLabel))
    .map((row) => row.slice(requestLabel.length))

Given('a plan with step {string} in progress', function (this: QueueWorld, step: string) {
  this.now = new Date('2026-11-02T12:00:00Z')
  writePlan(this, {
    issue,
    title: 'To decide queue',
    steps: [stepOf(step, 'Implement', 'in_progress', '2026-11-02T09:00:00Z')],
  })
})

Given(
  'a request {string} of type {string} on {string} with text {string}, waiting {int} minutes',
  function (this: QueueWorld, id: string, type: string, step: string, text: string, minutes: number) {
    assert.ok(this.now, 'the scenario sets the clock before raising a waiting request')
    const at = new Date(this.now.getTime() - minutes * minute).toISOString()
    raise(this, requestOf(id, type, step, text, at))
  },
)

Given('a pending request {string} raised at {word}', function (this: QueueWorld, id: string, time: string) {
  raise(this, requestOf(id, 'question', 's4', `Request ${id}`, `2026-11-02T${time}:00Z`))
})

Given('{int} pending requests are waiting', function (this: QueueWorld, count: number) {
  const start = Date.parse('2026-11-02T09:00:00Z')
  const lines = Array.from({ length: count }, (_, index) => {
    const id = `r-${index + 1}`
    return requestOf(id, 'question', 's4', `Request ${id}`, new Date(start + index * minute).toISOString())
  })
  this.requests = lines
  writeRequests(this, lines)
})

When('an answer to {string} is written and the panel polls', async function (this: QueueWorld, id: string) {
  writeResponses(this, [{ id, at: '2026-11-02T11:00:00Z', answer: 'Use table A' }])
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.texts = this.panel.texts()
})

Then(
  'the To decide queue shows {string} with type {string}, step {string} and waiting time {string}',
  function (this: QueueWorld, text: string, type: string, step: string, waiting: string) {
    const kind = type === 'question' ? 'Question' : type
    const title = step === 's4' ? 'Implement' : step
    assert.deepEqual(queueTexts(this), [`Request: ${text}`, `${kind} · dev-a · ${title}`, waiting, 'Blocking', 'Send'], JSON.stringify(this.texts))
  },
)

Given(
  'a request {string} on {string} with text {string} and blocking {word}',
  function (this: QueueWorld, id: string, step: string, text: string, blocking: string) {
    assert.ok(blocking === 'true' || blocking === 'false', `blocking must be true or false, not ${blocking}`)
    raise(this, { ...requestOf(id, 'question', step, text, '2026-11-02T10:00:00Z'), blocking: blocking === 'true' })
  },
)

Then('the To decide queue shows the blocking marker {word}', function (this: QueueWorld, marker: string) {
  assert.ok(marker === 'shown' || marker === 'none', `marker must be shown or none, not ${marker}`)
  assert.equal(queueTexts(this).includes('Blocking'), marker === 'shown', JSON.stringify(this.texts))
})

const assertQueueShows = (world: PanelWorld, first: string, second: string): void => {
  assert.deepEqual(requestTexts(world), [`Request ${first}`, `Request ${second}`], JSON.stringify(world.texts))
}

Then('the To decide queue shows {string} before {string}', function (this: QueueWorld, first: string, second: string) {
  assertQueueShows(this, first, second)
})

Then('the To decide queue shows only {string}', function (this: QueueWorld, id: string) {
  assert.deepEqual(requestTexts(this), [`Request ${id}`], JSON.stringify(this.texts))
})

Given('the next line of requests.jsonl is text that is not JSON', function (this: QueueWorld) {
  raise(this, 'this is not JSON')
})

Then('the panel shows the error row {string}', function (this: QueueWorld, row: string) {
  assert.ok(this.texts.includes(row), `no error row "${row}" in ${JSON.stringify(this.texts)}`)
})

Given(/^requests\.jsonl is (a directory|one byte over the bound)$/, function (this: QueueWorld, state: string) {
  const file = join(this.root, '.agent-flow', 'requests.jsonl')
  if (state === 'a directory') mkdirSync(file)
  else writeFileSync(file, 'a'.repeat(MAX_TEXT_LENGTH + 1))
})

Given('the request {string} is already answered', function (this: QueueWorld, id: string) {
  writeResponses(this, [{ id, at: '2026-11-02T11:00:00Z', answer: 'Use table A' }])
})

Then('the To decide section says {string}', function (this: QueueWorld, message: string) {
  assert.deepEqual(queueTexts(this), [message], JSON.stringify(this.texts))
})

Then('the To decide section does not say {string}', function (this: QueueWorld, message: string) {
  assert.ok(!queueTexts(this).includes(message), JSON.stringify(this.texts))
})

Then('the To decide section says neither {string} nor {string}', function (this: QueueWorld, first: string, second: string) {
  const rows = queueTexts(this)
  assert.ok(!rows.includes(first) && !rows.includes(second), JSON.stringify(this.texts))
})

Then('the To decide queue shows {string} and {string}', function (this: QueueWorld, first: string, second: string) {
  assertQueueShows(this, first, second)
})

Then('the To decide queue lists {int} requests', function (this: QueueWorld, count: number) {
  assert.equal(requestTexts(this).length, count, JSON.stringify(this.texts))
})

Then('the To decide queue ends with the notice {string}', function (this: QueueWorld, notice: string) {
  const rows = queueTexts(this)
  assert.equal(rows[rows.length - 1], notice, JSON.stringify(this.texts))
})
