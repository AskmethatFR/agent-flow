import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Given, Then } from '@cucumber/cucumber'
import type { QueuedRequest, Snapshot } from '@agent-flow/core/snapshot'

type QueueRpcWorld = {
  worktree: string
  snapshot: Snapshot
}

const agentFlowFileOf = (world: QueueRpcWorld, name: string): string => join(world.worktree, '.agent-flow', name)

const requestLine = (id: string, at: string): string =>
  `${JSON.stringify({ id, at, step: 's1', role: 'dev-a', type: 'question', text: 'Which table?', blocking: true })}\n`

const queuedNamed = (world: QueueRpcWorld, id: string): QueuedRequest => {
  const found = world.snapshot.queue.find((candidate) => candidate.id === id)
  assert.ok(found !== undefined, `"${id}" not in ${JSON.stringify(world.snapshot.queue)}`)
  return found
}

Given(
  'the requests file of that worktree has a request {string} raised at {string}',
  function (this: QueueRpcWorld, id: string, at: string): void {
    appendFileSync(agentFlowFileOf(this, 'requests.jsonl'), requestLine(id, at))
  },
)

Given('the plan of that worktree is text that is not JSON', function (this: QueueRpcWorld): void {
  writeFileSync(agentFlowFileOf(this, 'plan.json'), 'this is not JSON')
})

Then(
  'the snapshot queue lists {string} with its type, text, step, role, options and blocking',
  function (this: QueueRpcWorld, id: string): void {
    const { waitingTime: _, ...listed } = queuedNamed(this, id)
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

Then(
  'the queued request {string} of the snapshot has been waiting {string}',
  function (this: QueueRpcWorld, id: string, label: string): void {
    assert.equal(queuedNamed(this, id).waitingTime?.label, label)
  },
)

Then('the snapshot queue lists only {string}', function (this: QueueRpcWorld, id: string): void {
  assert.deepEqual(
    this.snapshot.queue.map((request) => request.id),
    [id],
  )
})

Given(
  'the answers file of that worktree has an answer to {string}',
  function (this: QueueRpcWorld, id: string): void {
    const answer = { id, at: '2026-11-01T09:40:00Z', answer: 'Use table A' }
    appendFileSync(agentFlowFileOf(this, 'responses.jsonl'), `${JSON.stringify(answer)}\n`)
  },
)

Given('the answers file of that worktree is a directory', function (this: QueueRpcWorld): void {
  mkdirSync(agentFlowFileOf(this, 'responses.jsonl'))
})

Then(
  'the snapshot queue lists {string} and {string} in that order',
  function (this: QueueRpcWorld, first: string, second: string): void {
    assert.deepEqual(
      this.snapshot.queue.map((request) => request.id),
      [first, second],
    )
  },
)
