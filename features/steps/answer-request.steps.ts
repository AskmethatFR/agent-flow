import { Given, Then, When } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerWith, answeredAt, idleRead, responsesPath } from './answer-delivery-world'
import type { AnswerDeliveryWorld, OwnRead } from './answer-delivery-world'

// Steps of answer-request.feature; the fakes and the shared steps (worktree, request, clock line, sends) are #177's.
const hostAgentOf = (world: AnswerDeliveryWorld, id: string, own?: OwnRead): void => {
  world.hostAgents = [{ id, worktreeRoot: world.worktree, updatedAt: '2026-12-08T08:00:00Z', ...(own && { own }) }]
}

// A fresh worktree whose responses.jsonl holds two lines: a valid answer to another request, then `second`.
// Two lines, as #177's "already has 2 lines", so its shared Then counts the earlier lines the same way.
const worktreeWithResponses = (world: AnswerDeliveryWorld, second: Record<string, unknown>): void => {
  world.root = realpathSync(mkdtempSync(join(tmpdir(), 'answer-request-')))
  world.worktree = join(world.root, 'watched')
  mkdirSync(join(world.worktree, '.agent-flow'), { recursive: true })
  const first = { id: 'dev-a-0', at: '2026-12-08T09:00:00.000Z', answer: 'Use the orders table' }
  world.responsesBefore = `${JSON.stringify(first)}\n${JSON.stringify(second)}\n`
  writeFileSync(responsesPath(world), world.responsesBefore)
}

Given(
  'a worktree whose responses.jsonl already has 2 lines, one of them the answer to {string}',
  function (this: AnswerDeliveryWorld, id: string): void {
    worktreeWithResponses(this, { id, at: '2026-12-08T09:30:00.000Z', answer: 'Use option A' })
  },
)

// An empty answer fails the frozen responses contract.
Given(
  'a worktree whose responses.jsonl holds a line for {string} that fails the contract',
  function (this: AnswerDeliveryWorld, id: string): void {
    worktreeWithResponses(this, { id, at: '2026-12-08T09:30:00.000Z', answer: '' })
  },
)

When(
  'the panel sends the answer {string} for {string} twice at the same moment',
  async function (this: AnswerDeliveryWorld, answer: string, requestId: string): Promise<void> {
    this.answered = { id: requestId, answer }
    const request = { workspaceId: 'w1', requestId, answer }
    await answerWith(this, request, request)
  },
)

Then(
  'one reply is {string} and the other is refused with {string}',
  function (this: AnswerDeliveryWorld, kind: string, reason: string): void {
    assert.equal(this.replies.length, 2)
    assert.deepEqual(
      this.replies.filter((reply) => reply.kind === kind),
      [{ kind, delivered: this.sends.length > 0 }],
    )
    assert.deepEqual(
      this.replies.filter((reply) => reply.kind === 'refused'),
      [{ kind: 'refused', reason }],
    )
  },
)

Then('responses.jsonl holds exactly one line with the id {string}', function (this: AnswerDeliveryWorld, id: string): void {
  const lines = readFileSync(responsesPath(this), 'utf8').split('\n').filter((line) => line !== '')
  assert.equal(lines.filter((line) => (JSON.parse(line) as { id: unknown }).id === id).length, 1)
})

Given('the host never settles the send', function (this: AnswerDeliveryWorld): void {
  this.neverSettles = true
})

Given('the host never settles the agent listing', function (this: AnswerDeliveryWorld): void {
  this.neverSettlesRead = 'listing'
})

Given('the host never settles its own read of the agent', function (this: AnswerDeliveryWorld): void {
  this.neverSettlesRead = 'own read'
})

Given('the host never settles the workspace lookup', function (this: AnswerDeliveryWorld): void {
  this.workspaces = { ref: () => ({ refresh: () => new Promise<never>(() => {}) }) }
})

Given('the host has an archived agent {string} on that worktree', function (this: AnswerDeliveryWorld, id: string): void {
  hostAgentOf(this, id, { ...idleRead(id), archivedAt: '2026-12-08T07:00:00.000Z' })
})

Given('the host has a closed agent {string} on that worktree', function (this: AnswerDeliveryWorld, id: string): void {
  hostAgentOf(this, id, { ...idleRead(id), status: 'closed' })
})

Given('the host lists an idle agent {string} on that worktree', function (this: AnswerDeliveryWorld, id: string): void {
  hostAgentOf(this, id)
})

// The own read is set on the agent the Given before it listed.
const setOwnRead = (world: AnswerDeliveryWorld, id: string, own: OwnRead): void => {
  const agent = world.hostAgents.find((hostAgent) => hostAgent.id === id)
  assert.ok(agent, `the host lists no agent ${id}`)
  agent.own = own
}

Given("the host's own read of {string} fails with a host error", function (this: AnswerDeliveryWorld, id: string): void {
  setOwnRead(this, id, 'fails')
})

Given("the host's own read of {string} finds no agent", function (this: AnswerDeliveryWorld, id: string): void {
  setOwnRead(this, id, 'finds nothing')
})

Given(
  'the host has an idle agent {string} on that worktree whose own read has pending permissions {word}',
  function (this: AnswerDeliveryWorld, id: string, value: string): void {
    const { pendingPermissions: _listed, ...withoutList } = idleRead(id)
    const reads: Record<string, Record<string, unknown>> = {
      missing: withoutList,
      null: { ...withoutList, pendingPermissions: null },
    }
    const own = reads[value]
    assert.ok(own, `unknown pending permissions value: ${value}`)
    hostAgentOf(this, id, own)
  },
)

When(
  'the panel sends the answer {string} for {string}',
  async function (this: AnswerDeliveryWorld, answer: string, requestId: string): Promise<void> {
    this.answered = { id: requestId, answer }
    await answerWith(this, { workspaceId: 'w1', requestId, answer })
  },
)

When(
  'the panel sends an answer of {int} characters {string} for {string}',
  async function (this: AnswerDeliveryWorld, length: number, character: string, requestId: string): Promise<void> {
    const answer = character.repeat(length)
    this.answered = { id: requestId, answer }
    await answerWith(this, { workspaceId: 'w1', requestId, answer })
  },
)

const validRequest = { workspaceId: 'w1', requestId: 'dev-a-1', answer: 'Use option B' }

// The refusals the daemon owns beyond the shape checks of answer-delivery S4: the rest of the line, and the cap by characters.
const malformedAnswers: Record<string, string> = {
  'a line feed inside the answer': 'one\ntwo',
  'a carriage return inside the answer': 'one\rtwo',
  'a line feed at the end of the answer': 'Use option B\n',
  'only spaces': '   ',
  '65537 characters': 'x'.repeat(64 * 1024 + 1),
}

When(
  'the panel sends the malformed answer {string}',
  async function (this: AnswerDeliveryWorld, malformed: string): Promise<void> {
    const answer = malformedAnswers[malformed]
    assert.ok(answer !== undefined, `unknown malformed answer: ${malformed}`)
    await answerWith(this, { ...validRequest, answer })
  },
)

Then(
  'responses.jsonl holds one new line with the id {string}, the clock time and that answer',
  function (this: AnswerDeliveryWorld, id: string): void {
    const line = JSON.stringify({ id, at: answeredAt.toISOString(), answer: this.answered.answer })
    assert.equal(readFileSync(responsesPath(this), 'utf8'), `${this.responsesBefore ?? ''}${line}\n`)
  },
)

Then('the reply is {string} and not delivered', function (this: AnswerDeliveryWorld, kind: string): void {
  assert.deepEqual(this.reply, { kind, delivered: false })
})
