import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { queueOf } from '@agent-flow/core/snapshot'
import type { AgentFlowFile, Queue, QueuedRequest } from '@agent-flow/core/snapshot'

type QueueWorld = {
  requestsText: string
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

const requestNamed = (world: QueueWorld, id: string): QueuedRequest => {
  const found = world.queue.queue.find((candidate) => candidate.id === id)
  assert.ok(found !== undefined)
  return found
}

Given('a request {string} raised at {string}', function (this: QueueWorld, id: string, at: string): void {
  this.requestsText = [this.requestsText, requestLine(id, at)].filter((text) => text !== undefined).join('\n')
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

Given('no answers file', function (this: QueueWorld): void {
  this.responses = { unavailable: 'missing' }
})

When('the queue is read at {string}', function (this: QueueWorld, now: string): void {
  this.queue = queueOf(this.requestsText, this.responses, new Date(now))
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
