import assert from 'node:assert/strict'
import { appendFileSync, linkSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Given, Then } from '@cucumber/cucumber'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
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
    const { waitingTime: _, longWait: __, stepTitle: ___, ...listed } = queuedNamed(this, id)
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

const requestsObstacles: Record<string, (world: QueueRpcWorld) => void> = {
  'a directory': (world) => mkdirSync(agentFlowFileOf(world, 'requests.jsonl')),
  'a symlink to a file outside the worktree': (world) => {
    const outside = join(world.worktree, '..', 'outside-requests.jsonl')
    writeFileSync(outside, requestLine('r-1', '2026-11-01T09:22:00Z'))
    symlinkSync(outside, agentFlowFileOf(world, 'requests.jsonl'))
  },
  'a hard link': (world) => {
    const original = join(world.worktree, 'original-requests.jsonl')
    writeFileSync(original, requestLine('r-1', '2026-11-01T09:22:00Z'))
    linkSync(original, agentFlowFileOf(world, 'requests.jsonl'))
  },
  'one byte over the bound': (world) => writeFileSync(agentFlowFileOf(world, 'requests.jsonl'), 'a'.repeat(MAX_TEXT_LENGTH + 1)),
}

Given(
  /^the requests file of that worktree is (a directory|a symlink to a file outside the worktree|a hard link|one byte over the bound)$/,
  function (this: QueueRpcWorld, state: string): void {
    const obstacle = requestsObstacles[state]
    assert.ok(obstacle !== undefined, state)
    obstacle(this)
  },
)

Then('the snapshot flags the requests as unreadable', function (this: QueueRpcWorld): void {
  assert.equal(this.snapshot.requestsUnreadable, true)
})

Then('the snapshot does not flag the requests as unreadable', function (this: QueueRpcWorld): void {
  assert.equal(this.snapshot.requestsUnreadable, false)
})

Then('the snapshot queue is empty', function (this: QueueRpcWorld): void {
  assert.deepEqual(this.snapshot.queue, [])
})
