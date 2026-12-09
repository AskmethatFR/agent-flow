import { Given, Then, When } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import { answerWith, idleRead } from './answer-delivery-world'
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

Then('the reply is {string} and not delivered', function (this: AnswerDeliveryWorld, kind: string): void {
  assert.deepEqual(this.reply, { kind, delivered: false })
})
