import { Given, Then, When } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { act } from 'react-test-renderer'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerWith, answeredAt, idleRead, responsesPath } from './answer-delivery-world'
import type { AnswerDeliveryWorld, OwnRead } from './answer-delivery-world'
import { itemIdOf, openedPanel } from '../support/panel-host.ts'
import { queueTexts, raise, requestLabel, requestOf } from './to-decide-queue.steps.ts'
import type { QueueWorld } from './to-decide-queue.steps.ts'

// The panel steps (S1, S23): the panel opened on a worktree, the daemon answering the panel at the RPC boundary.
Given(
  'a pending request {string} on {string} with text {string} and no options',
  function (this: QueueWorld, id: string, step: string, text: string): void {
    raise(this, requestOf(id, 'question', step, text, '2026-11-02T10:00:00Z'))
  },
)

Given(
  'a pending request {string} on {string} with the options {string} and {string}',
  function (this: QueueWorld, id: string, step: string, first: string, second: string): void {
    raise(this, { ...requestOf(id, 'question', step, `Request ${id}`, '2026-11-02T10:00:00Z'), options: [first, second] })
  },
)

Given('the daemon replies answered and not delivered', function (this: QueueWorld): void {
  this.answerReply = { kind: 'answered', delivered: false }
})

Given('the daemon refuses the answer with {string}', function (this: QueueWorld, reason: string): void {
  this.answerReply = { kind: 'refused', reason }
})

Given('the daemon does not answer the panel', function (this: QueueWorld): void {
  this.answerUnreachable = true
})

When('I send the answer {string} to {string}', async function (this: QueueWorld, answer: string, named: string): Promise<void> {
  const id = itemIdOf(this, named)
  const panel = await openedPanel(this)
  await panel.changeText(`answer-${id}`, answer)
  await panel.pressId(`send-${id}`)
  this.texts = panel.texts()
})

// S17: the first send, its reply still pending or already answered, then the same send once more.
Given(
  'I have sent the answer {string} to {string} and the daemon has not replied yet',
  async function (this: QueueWorld, answer: string, id: string): Promise<void> {
    this.answerPending = true
    await this.panel.changeText(`answer-${id}`, answer)
    await this.panel.pressId(`send-${id}`)
  },
)

Given(
  'I have sent the answer {string} to {string} and the daemon has replied answered',
  async function (this: QueueWorld, answer: string, id: string): Promise<void> {
    this.answerReply = { kind: 'answered', delivered: true }
    await this.panel.changeText(`answer-${id}`, answer)
    await this.panel.pressId(`send-${id}`)
  },
)

When('I send the answer {string} to {string} again', async function (this: QueueWorld, answer: string, id: string): Promise<void> {
  await this.panel.changeText(`answer-${id}`, answer)
  await this.panel.pressId(`send-${id}`)
  this.texts = this.panel.texts()
})

Then('the daemon has received one answer for {string}', function (this: QueueWorld, id: string): void {
  assert.deepEqual(
    (this.answers ?? []).map((received) => (received as { requestId: string }).requestId),
    [id],
  )
})

When('I send the option {string} to {string}',async function (this: QueueWorld, option: string, id: string): Promise<void> {
  await this.panel.press(option)
  await this.panel.pressId(`send-${id}`)
  this.texts = this.panel.texts()
})

Given('I have chosen the option {string} of {string}', async function (this: QueueWorld, option: string, _id: string): Promise<void> {
  await this.panel.press(option)
})

Given('I have typed {string} in the answer of {string}', async function (this: QueueWorld, text: string, id: string): Promise<void> {
  await this.panel.changeText(`answer-${id}`, text)
})

When('the panel polls', async function (this: QueueWorld): Promise<void> {
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.texts = this.panel.texts()
})

// "No other answer" is the same deepEqual as the plain step: this.answers holds every answer the daemon received.
Then(
  'the daemon receives the answer {string} for {string} and no other answer',
  function (this: QueueWorld, answer: string, id: string): void {
    assert.deepEqual(this.answers, [{ workspaceId: 'w1', requestId: id, answer }])
  },
)

// S27: one snapshot call fails, then the next one succeeds.
When('one poll gets no answer from the server and the next poll does', async function (this: QueueWorld): Promise<void> {
  this.snapshotUnreachable = true
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.snapshotUnreachable = false
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.texts = this.panel.texts()
})

Given('the daemon replies answered and delivered', function (this: QueueWorld): void {
  this.answerReply = { kind: 'answered', delivered: true }
})

Given('I have sent the answer {string} to {string}', async function (this: QueueWorld, answer: string, id: string): Promise<void> {
  await this.panel.changeText(`answer-${id}`, answer)
  await this.panel.pressId(`send-${id}`)
})

Then(
  'the To decide section ends with {string} then {string}',
  function (this: QueueWorld, first: string, second: string): void {
    assert.deepEqual(queueTexts(this).slice(-2), [first, second], JSON.stringify(this.texts))
  },
)

Then('the answer field of {string} still shows {string}', function (this: QueueWorld, id: string, text: string): void {
  assert.equal(this.panel.valueOf(`answer-${id}`), text)
})

Then(
  'the daemon receives the answer {string} for {string}',
  function (this: QueueWorld, answer: string, id: string): void {
    assert.deepEqual(this.answers, [{ workspaceId: 'w1', requestId: id, answer }])
  },
)

// The rows of one request: from its "Request: " row to the next request's, or to the end of the queue.
const rowsOf = (world: QueueWorld, id: string): string[] => {
  const request = world.requests?.find((line) => typeof line !== 'string' && line.id === id)
  assert.ok(request !== undefined && typeof request !== 'string', `no request ${id} was raised`)
  const rows = queueTexts(world)
  const start = rows.indexOf(`${requestLabel}${String(request.text)}`)
  assert.ok(start >= 0, `no row for ${id} in ${JSON.stringify(world.texts)}`)
  const next = rows.findIndex((row, index) => index > start && row.startsWith(requestLabel))
  return rows.slice(start, next < 0 ? undefined : next)
}

// What a request offers is what follows its Blocking marker (raised blocking) up to the Send button.
const offeredBy = (world: QueueWorld, id: string): string[] => {
  const rows = rowsOf(world, id)
  return rows.slice(rows.indexOf('Blocking') + 1, rows.indexOf('Send'))
}

Then(
  'the request {string} offers the options {string} and {string}',
  function (this: QueueWorld, id: string, first: string, second: string): void {
    assert.deepEqual(offeredBy(this, id), [first, second], JSON.stringify(this.texts))
  },
)

Then('the request {string} offers no option and an answer field', function (this: QueueWorld, id: string): void {
  assert.deepEqual(offeredBy(this, id), [], JSON.stringify(this.texts))
  assert.equal(this.panel.valueOf(`answer-${id}`), '')
})

Then('the panel shows {string} under {string}', function (this: QueueWorld, message: string, id: string): void {
  assert.ok(rowsOf(this, id).includes(message), JSON.stringify(this.texts))
})

Then('the panel does not show {string}', function (this: QueueWorld, message: string): void {
  assert.ok(!this.texts.includes(message), JSON.stringify(this.texts))
})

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
