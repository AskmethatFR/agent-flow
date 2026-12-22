import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { queueOf } from '@agent-flow/core/snapshot'
import type { AgentFlowFile, FileUnavailable, Queue, QueuedRequest } from '@agent-flow/core/snapshot'

type QueueWorld = {
  requests?: FileUnavailable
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

const requestNamed = (world: QueueWorld, id: string): QueuedRequest => {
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
  this.queue = queueOf(this.requests ?? this.requestsText ?? '', this.responses, new Date(now))
})

Given('no requests file', function (this: QueueWorld): void {
  this.requests = { unavailable: 'missing' }
})

Given('the requests file cannot be read', function (this: QueueWorld): void {
  this.requests = { unavailable: 'unreadable' }
})

Given('the requests file exceeds the limit', function (this: QueueWorld): void {
  this.requests = { unavailable: 'too-large' }
})

Given('the answers file cannot be read', function (this: QueueWorld): void {
  this.responses = { unavailable: 'unreadable' }
})

Then(
  'the only error is in {string}, {string}',
  function (this: QueueWorld, file: string, message: string): void {
    assert.deepEqual(this.queue.errors, [{ file, location: null, field: null, message }])
  },
)

Then('the queue lists only {string}', function (this: QueueWorld, id: string): void {
  assert.deepEqual(
    this.queue.queue.map((request) => request.id),
    [id],
  )
})

const notJson = 'this is not JSON'

Given('line 2 of requests.jsonl is {string}', function (this: QueueWorld, line: string): void {
  const second = line === 'text that is not JSON' ? notJson : requestLine('r-1', '2026-10-22T10:30:00Z')
  this.requestsText = `${this.requestsText}\n${second}`
})

Given('line 1 of responses.jsonl is text that is not JSON', function (this: QueueWorld): void {
  this.responses = notJson
})

Then(
  'the only error is in {string} at line {int}, field {string}, {string}',
  function (this: QueueWorld, file: string, location: number, field: string, message: string): void {
    assert.deepEqual(this.queue.errors, [{ file, location, field: field === 'none' ? null : field, message }])
  },
)

Then('the queue is empty', function (this: QueueWorld): void {
  assert.deepEqual(this.queue.queue, [])
})
Then(
  'the queue lists {string} with its type, text, step, role, options and blocking',
  function (this: QueueWorld, id: string): void {
    const { waitingTime, longWait: _, ...listed } = requestNamed(this, id)
    assert.ok(waitingTime !== undefined)
    assert.deepEqual(listed, {
      id,
      step: 's1',
      role: 'dev-a',
      type: 'question',
      text: 'Which table?',
      options: [],
      blocking: true,
      origin: 'request',
    })
  },
)

Then('the request {string} has been waiting {string}', function (this: QueueWorld, id: string, label: string): void {
  assert.equal(requestNamed(this, id).waitingTime?.label, label)
})

// "r-1" is the oldest, one second before "r-2" and so on; the file lists the newest first.
Given('{int} pending requests, the file listing the newest first', function (this: QueueWorld, count: number): void {
  this.requestsText = Array.from({ length: count }, (_, index) => count - index)
    .map((rank) => requestLine(`r-${rank}`, new Date(Date.UTC(2026, 9, 22, 8, 0, rank)).toISOString().replace('.000Z', 'Z')))
    .join('\n')
})

Then('the queue carries the {int} oldest requests, in queue order', function (this: QueueWorld, carried: number): void {
  assert.deepEqual(
    this.queue.queue.map(({ id }) => id),
    Array.from({ length: carried }, (_, index) => `r-${index + 1}`),
  )
})

Then('{int} requests are omitted', function (this: QueueWorld, omitted: number): void {
  assert.equal(this.queue.omittedRequests, omitted)
})
