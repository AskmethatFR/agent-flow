import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { queueOf } from '@agent-flow/core/snapshot'
import type { AgentFlowFile, Queue, QueuedRequest } from '@agent-flow/core/snapshot'

type QueueWorld = {
  requestsText?: string
  responses: AgentFlowFile
  queue: Queue
}

const requestLine = (id: string, at: string): string =>
  JSON.stringify({
    id,
    at,
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table?',
    blocking: true,
  })

const responseLine = (id: string): string => JSON.stringify({ id, at: '2026-10-22T10:10:00Z', answer: 'The orders table.' })

const requestNamed =(world: QueueWorld, id: string): QueuedRequest => {
  const found = world.queue.queue.find((candidate) => candidate.id === id)
  assert.ok(found !== undefined)
  return found
}

Given('a request {string} raised at {string}', function (this: QueueWorld, id: string, at: string): void {
  const line = requestLine(id, at)
  this.requestsText = this.requestsText === undefined ? line : `${this.requestsText}\n${line}`
})

Then(
  'the queue lists {string}, {string}, {string} in that order',
  function (this: QueueWorld, first: string, second: string, third: string): void {
    assert.deepEqual(
      this.queue.queue.map(({ id }) => id),
      [first, second, third],
    )
  },
)

Then('the queue lists {string}, {string} in that order', function (this: QueueWorld, first: string, second: string): void {
  assert.deepEqual(
    this.queue.queue.map(({ id }) => id),
    [first, second],
  )
})

Then('the request {string} has no waiting time', function (this: QueueWorld, id: string): void {
  assert.equal(requestNamed(this, id).waitingTime, null)
})

Then('the queue has no error', function (this: QueueWorld): void {
  assert.deepEqual(this.queue.errors, [])
})

Given('no answers file', function (this: QueueWorld): void {
  this.responses = { unavailable: 'missing' }
})

Given('an answer to {string}', function (this: QueueWorld, id: string): void {
  const line = responseLine(id)
  this.responses = typeof this.responses === 'string' ? `${this.responses}\n${line}` : line
})

When('the queue is read at {string}', function (this: QueueWorld, now: string): void {
  this.queue = queueOf(this.requestsText ?? '', this.responses, new Date(now))
})

Then('the queue lists only {string}', function (this: QueueWorld, id: string): void {
  assert.deepEqual(
    this.queue.queue.map((request) => request.id),
    [id],
  )
})

Then('the queue is empty', function (this: QueueWorld): void {
  assert.deepEqual(this.queue.queue, [])
})

Then(
  'the queue lists {string} with its type, text, step, role, options and blocking',
  function (this: QueueWorld, id: string): void {
    const { waitingTime, ...listed } = requestNamed(this, id)
    assert.ok(waitingTime !== undefined)
    assert.deepEqual(listed, {
      id,
      step: 's1',
      role: 'dev-a',
      type: 'question',
      text: 'Which table?',
      options: [],
      blocking: true,
    })
  },
)

Then('the request {string} has been waiting {string}', function (this: QueueWorld, id: string, label: string): void {
  assert.equal(requestNamed(this, id).waitingTime?.label, label)
})
