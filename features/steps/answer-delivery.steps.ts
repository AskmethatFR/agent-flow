import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'
import { MAX_TEXT_LENGTH, validateRequests } from '@agent-flow/core/contracts'
import { createAnswerRequest } from '@agent-flow/daemon/answer'
import type { AnswerAgents, AnswerReply } from '@agent-flow/daemon/answer'
import type { WorkspaceSource } from '@agent-flow/daemon/snapshot'

type AgentEntries = Awaited<ReturnType<AnswerAgents['list']>>['entries']

// An agent as the host holds it: where it works and when it was last updated.
// `held` is what else the host reports on the agent (a pending permission, an attention reason).
type HostAgent = { id: string; worktreeRoot: string; updatedAt: string; held?: Record<string, unknown> }

// What the recorder saw of one `agents.ref(id).send(text, options)` call.
type Send = { agentId: string; text: string; options: unknown; responsesWhenSent: string | null }

type AnswerDeliveryWorld = {
  root: string
  worktree: string
  responsesBefore: string | null
  workspaces: WorkspaceSource | undefined
  before: Map<string, string>
  hostAgents: HostAgent[]
  sends: Send[]
  answered: { id: string; answer: string }
  rejection: (Error & { code?: string }) | undefined
  listing: Error | undefined
  reply: AnswerReply
}

const answeredAt = new Date('2026-12-08T10:00:00.000Z')

const earlierLines = [
  JSON.stringify({ id: 'dev-a-0', at: '2026-12-08T09:00:00.000Z', answer: 'Use the orders table' }),
  JSON.stringify({ id: 'dev-b-1', at: '2026-12-08T09:30:00.000Z', answer: 'Keep it' }),
]

const workspaceOf = (worktreeRoot: string): WorkspaceSource => ({
  ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot } } }) }),
})

const responsesPath = (world: AnswerDeliveryWorld): string => join(world.worktree, '.agent-flow', 'responses.jsonl')

Given(
  'a worktree whose responses.jsonl is absent',
  function (this: AnswerDeliveryWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'answer-delivery-')))
    this.worktree = join(this.root, 'watched')
    mkdirSync(join(this.worktree, '.agent-flow'), { recursive: true })
    this.responsesBefore = null
  },
)

Given(
  'a worktree whose responses.jsonl already has 2 lines',
  function (this: AnswerDeliveryWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'answer-delivery-')))
    this.worktree = join(this.root, 'watched')
    mkdirSync(join(this.worktree, '.agent-flow'), { recursive: true })
    this.responsesBefore = `${earlierLines.join('\n')}\n`
    writeFileSync(responsesPath(this), this.responsesBefore)
  },
)

const agentFlowOf = (world: AnswerDeliveryWorld): string => join(world.worktree, '.agent-flow')
const outsideOf = (world: AnswerDeliveryWorld): string => join(world.root, 'outside')

// A FIFO is listed, never read: reading it would block.
const snapshotOf = (root: string): Map<string, string> => {
  const entries = new Map<string, string>()
  for (const relative of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    const path = join(root, relative)
    const stats = lstatSync(path)
    if (stats.isSymbolicLink()) entries.set(relative, `link:${readlinkSync(path)}`)
    else if (stats.isDirectory()) entries.set(relative, 'dir')
    else if (stats.isFIFO()) entries.set(relative, 'fifo')
    else entries.set(relative, `file:${readFileSync(path, 'utf8')}`)
  }
  return entries
}

const unsafeTargets: Record<string, (world: AnswerDeliveryWorld) => void> = {
  'responses.jsonl is a symlink to an outside file': (world) => {
    mkdirSync(outsideOf(world))
    const moved = join(outsideOf(world), 'responses.jsonl')
    renameSync(responsesPath(world), moved)
    symlinkSync(moved, responsesPath(world))
  },
  'responses.jsonl is a FIFO': (world) => {
    rmSync(responsesPath(world))
    execFileSync('mkfifo', [responsesPath(world)])
  },
  'responses.jsonl has a second hard link': (world) => {
    mkdirSync(outsideOf(world))
    linkSync(responsesPath(world), join(outsideOf(world), 'responses.jsonl'))
  },
  'responses.jsonl is already at the size bound': (world) => {
    writeFileSync(responsesPath(world), `${'x'.repeat(MAX_TEXT_LENGTH - 1)}\n`)
  },
  '.agent-flow is a symlink to an outside folder': (world) => {
    mkdirSync(outsideOf(world))
    const moved = join(outsideOf(world), 'agent-flow')
    renameSync(agentFlowOf(world), moved)
    symlinkSync(moved, agentFlowOf(world))
  },
}

Given('the target is made unsafe by {string}', function (this: AnswerDeliveryWorld, unsafe: string): void {
  const makeUnsafe = unsafeTargets[unsafe]
  assert.ok(makeUnsafe, `unknown unsafe target: ${unsafe}`)
  makeUnsafe(this)
})

Given('the host does not know the workspace', function (this: AnswerDeliveryWorld): void {
  this.workspaces = { ref: () => ({ refresh: async () => null }) }
})

Given('the host has no agent on that worktree', function (this: AnswerDeliveryWorld): void {
  this.hostAgents = []
})

Given(
  'the host has an idle agent {string} on that worktree',
  function (this: AnswerDeliveryWorld, id: string): void {
    this.hostAgents = [{ id, worktreeRoot: this.worktree, updatedAt: '2026-12-08T08:00:00Z' }]
  },
)

const hostStates: Record<string, Record<string, unknown>> = {
  'a pending permission': { pendingPermissions: [{ id: 'permission-1' }] },
  'the attention reason permission': { pendingPermissions: [], attentionReason: 'permission' },
  'pending permissions that are neither a list nor null': { pendingPermissions: 'unexpected' },
}

Given(
  'the host has the agent {string} on that worktree with {string}',
  function (this: AnswerDeliveryWorld, id: string, state: string): void {
    const held = hostStates[state]
    assert.ok(held, `unknown host state: ${state}`)
    this.hostAgents = [{ id, worktreeRoot: this.worktree, updatedAt: '2026-12-08T08:00:00Z', held }]
  },
)

// The host's receipt codes are modelled as an Error with a `code` (messaging.md gives the codes, not the shape).
const hostRejections: Record<string, () => Error & { code?: string }> = {
  agent_request_key_conflict: () =>
    Object.assign(new Error('host refused the send: agent_request_key_conflict'), { code: 'agent_request_key_conflict' }),
  agent_request_outcome_unknown: () =>
    Object.assign(new Error('host refused the send: agent_request_outcome_unknown'), {
      code: 'agent_request_outcome_unknown',
    }),
  'an unrelated host error': () => new Error('host fell over: sentinel-reason-9d2e'),
}

Given('the host rejects the send with {string}', function (this: AnswerDeliveryWorld, rejection: string): void {
  const rejects = hostRejections[rejection]
  assert.ok(rejects, `unknown rejection: ${rejection}`)
  this.rejection = rejects()
})

Given('the host has these agents:', function (this: AnswerDeliveryWorld, table: DataTable): void {
  const elsewhere = join(this.root, 'elsewhere')
  mkdirSync(elsewhere)
  const rootOf = { 'that worktree': this.worktree, 'another worktree': elsewhere }
  this.hostAgents = table.hashes().map(({ agent, worktree, updated }) => {
    const worktreeRoot = rootOf[worktree as keyof typeof rootOf]
    assert.ok(worktreeRoot, `unknown worktree: ${worktree}`)
    return { id: agent as string, worktreeRoot, updatedAt: updated as string }
  })
})

const requestLineOf = (id: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    id,
    at: '2026-12-08T09:45:00.000Z',
    step: 'S1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table holds the orders for the nightly export?',
    blocking: true,
    ...extra,
  })

const requestsPath = (world: AnswerDeliveryWorld): string => join(agentFlowOf(world), 'requests.jsonl')

Given(
  'the worktree has the request {string} in requests.jsonl',
  function (this: AnswerDeliveryWorld, id: string): void {
    const line = requestLineOf(id)
    assert.ok(validateRequests(line).accepted, 'the request line must satisfy the frozen contract')
    writeFileSync(requestsPath(this), `${line}\n`)
  },
)

// Each state leaves the request absent, unreadable or over the bound for the wake, never for the answer.
const requestStates: Record<string, (world: AnswerDeliveryWorld) => void> = {
  'is missing': (world) => rmSync(requestsPath(world), { force: true }),
  'holds only another id': (world) => writeFileSync(requestsPath(world), `${requestLineOf('dev-b-1')}\n`),
  'holds the id on a line that fails the contract': (world) =>
    writeFileSync(requestsPath(world), `${requestLineOf('dev-a-1', { blocking: 'yes' })}\n`),
  'is a symlink to a valid outside file': (world) => {
    mkdirSync(outsideOf(world))
    const moved = join(outsideOf(world), 'requests.jsonl')
    writeFileSync(moved, `${requestLineOf('dev-a-1')}\n`)
    symlinkSync(moved, requestsPath(world))
  },
  'is over the size bound': (world) =>
    writeFileSync(requestsPath(world), `${requestLineOf('dev-a-1')}\n${' '.repeat(MAX_TEXT_LENGTH)}`),
}

Given('the worktree requests.jsonl is {string}', function (this: AnswerDeliveryWorld, state: string): void {
  const makeState = requestStates[state]
  assert.ok(makeState, `unknown requests.jsonl state: ${state}`)
  makeState(this)
})

// The host orders and pages its agents as the request asks; the daemon never sorts.
const listedBy = (hostAgents: HostAgent[], options: Parameters<AnswerAgents['list']>[0]): AgentEntries => {
  const sorted = [...hostAgents]
  for (const { key, direction } of [...options.sort].reverse()) {
    assert.equal(key, 'updated_at', `the host sorts on updated_at only, not ${key}`)
    const sign = direction === 'desc' ? -1 : 1
    sorted.sort((a, b) => sign * (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)))
  }
  return sorted
    .slice(0, options.page.limit)
    .map(({ id, worktreeRoot, held }) => ({
      agent: { id, status: 'idle', ...held },
      project: { checkout: { worktreeRoot } },
    }))
}

// The host's refusals are modelled as Errors too (agent-state.md and messaging.md give no shape for them).
const hostListings: Record<string, () => Error> = {
  'a host error': () => new Error('host down: sentinel-list-3e8a'),
  'a refusal for lack of permission': () => new Error('host refused the list: permission denied'),
}

Given('the host fails the agent listing with {string}', function (this: AnswerDeliveryWorld, failure: string): void {
  const fails = hostListings[failure]
  assert.ok(fails, `unknown listing failure: ${failure}`)
  this.listing = fails()
})

// The recorder: every `ref(id).send(...)` lands in `sends`, with responses.jsonl as it was at that moment.
const agentsOf = (world: AnswerDeliveryWorld): AnswerAgents => ({
  list: async (options) => {
    if (world.listing !== undefined) throw world.listing
    return { entries: listedBy(world.hostAgents, options) }
  },
  ref: (agentId) => ({
    send: async (text, options) => {
      const responsesWhenSent = existsSync(responsesPath(world)) ? readFileSync(responsesPath(world), 'utf8') : null
      world.sends.push({ agentId, text, options, responsesWhenSent })
      if (world.rejection !== undefined) throw world.rejection
    },
  }),
})

const answerWith = async (world: AnswerDeliveryWorld, request: unknown): Promise<void> => {
  const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })
  world.before = snapshotOf(world.root)
  world.sends = []
  world.reply = await answerRequest(request, world.workspaces ?? workspaceOf(world.worktree), agentsOf(world))
}

const validRequest = { workspaceId: 'w1', requestId: 'dev-a-1', answer: 'Use option B' }

const malformedRequests: Record<string, unknown> = {
  'an empty answer': { ...validRequest, answer: '' },
  'an id with a character outside the pattern': { ...validRequest, requestId: 'dev a 1' },
  'an id of 65 characters': { ...validRequest, requestId: 'a'.repeat(65) },
  'an extra key': { ...validRequest, extra: 1 },
  'a non-string answer': { ...validRequest, answer: 4 },
}

When(
  'the human answers {string} with {string}',
  async function (this: AnswerDeliveryWorld, requestId: string, answer: string): Promise<void> {
    this.answered = { id: requestId, answer }
    await answerWith(this, { workspaceId: 'w1', requestId, answer })
  },
)

When(
  'the human sends the malformed answer {string}',
  async function (this: AnswerDeliveryWorld, malformed: string): Promise<void> {
    const request = malformedRequests[malformed]
    assert.ok(request !== undefined, `unknown malformed answer: ${malformed}`)
    await answerWith(this, request)
  },
)

Then(
  'responses.jsonl holds one new line with the id {string}, the clock time and the answer {string}',
  function (this: AnswerDeliveryWorld, id: string, answer: string): void {
    const lines = readFileSync(responsesPath(this), 'utf8').split('\n')
    const earlier = this.responsesBefore === null ? 0 : earlierLines.length
    assert.deepEqual(lines.slice(earlier), [JSON.stringify({ id, at: answeredAt.toISOString(), answer }), ''])
  },
)

Then(
  'the earlier lines of responses.jsonl are unchanged byte for byte',
  function (this: AnswerDeliveryWorld): void {
    const text = readFileSync(responsesPath(this), 'utf8')
    assert.ok(text.startsWith(this.responsesBefore ?? ''))
  },
)

Then('the reply is {string}', function (this: AnswerDeliveryWorld, kind: string): void {
  assert.deepEqual(this.reply, { kind })
})

Then('the reply is refused with {string}', function (this: AnswerDeliveryWorld, reason: string): void {
  assert.deepEqual(this.reply, { kind: 'refused', reason })
})

Then('nothing under the worktree or beside it has changed', function (this: AnswerDeliveryWorld): void {
  assert.deepEqual(snapshotOf(this.root), this.before)
})

Then('no send is recorded', function (this: AnswerDeliveryWorld): void {
  assert.deepEqual(this.sends, [])
})

Then(
  'exactly one send is recorded, to {string}',
  function (this: AnswerDeliveryWorld, agentId: string): void {
    assert.equal(this.sends.length, 1)
    assert.equal(this.sends[0]?.agentId, agentId)
  },
)

Then('the sent text is {string}', function (this: AnswerDeliveryWorld, text: string): void {
  assert.equal(this.sends[0]?.text, text)
})

Then(
  'the send options are exactly {string} and the message id {string}',
  function (this: AnswerDeliveryWorld, activeTurnBehavior: string, messageId: string): void {
    assert.deepEqual(this.sends[0]?.options, { activeTurnBehavior, messageId })
  },
)

Then('the reply carries no text of the listing failure', function (this: AnswerDeliveryWorld): void {
  assert.ok(this.listing !== undefined, 'a listing failure must have been set up')
  assert.ok(!JSON.stringify(this.reply).includes(this.listing.message))
})

Then('the answer {string} appears nowhere in the call', function (this: AnswerDeliveryWorld, answer: string): void {
  assert.ok(this.sends.length > 0, 'a send must have been recorded')
  const { agentId, text, options } = this.sends[0] as Send
  assert.ok(!JSON.stringify({ agentId, text, options }).includes(answer))
})

Then('the reply carries no text of the rejection', function (this: AnswerDeliveryWorld): void {
  assert.ok(this.rejection !== undefined, 'a rejection must have been set up')
  const { message, code } = this.rejection
  const reply = JSON.stringify(this.reply)
  assert.ok(!reply.includes(message))
  if (code !== undefined) assert.ok(!reply.includes(code))
})

Then('responses.jsonl already held the answer line when the send ran', function (this: AnswerDeliveryWorld): void {
  const { id, answer } = this.answered
  const answerLine = JSON.stringify({ id, at: answeredAt.toISOString(), answer })
  assert.equal(this.sends[0]?.responsesWhenSent, `${this.responsesBefore ?? ''}${answerLine}\n`)
})

After(function (this: AnswerDeliveryWorld): void {
  if (this.root !== undefined && existsSync(this.root)) rmSync(this.root, { recursive: true, force: true })
})
