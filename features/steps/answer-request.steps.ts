import { Given, Then, When } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { answerWith, answeredAt, idleRead, responsesPath } from './answer-delivery-world'
import type { AnswerDeliveryWorld, OwnRead } from './answer-delivery-world'

// Steps of answer-request.feature; the fakes and the shared steps (worktree, request, clock line, sends) are #177's.
const hostAgentOf = (world: AnswerDeliveryWorld, id: string, own?: OwnRead): void => {
  world.hostAgents = [{ id, worktreeRoot: world.worktree, updatedAt: '2026-12-08T08:00:00Z', ...(own && { own }) }]
}

Given('the host never settles the send', function (this: AnswerDeliveryWorld): void {
  this.neverSettles = true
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
