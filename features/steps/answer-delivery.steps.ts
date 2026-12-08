import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createAnswerRequest } from '@agent-flow/daemon/answer'
import type { AnswerReply } from '@agent-flow/daemon/answer'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'

type AnswerDeliveryWorld = {
  root: string
  worktree: string
  responsesBefore: string | null
  agents: AgentSource & { send(text: string): Promise<void> }
  sent: string[]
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

Given('the host has no agent on that worktree', function (this: AnswerDeliveryWorld): void {
  const sent: string[] = []
  this.sent = sent
  // The send recorder: any wake the daemon sent would land in `sent`.
  this.agents = { list: async () => ({ entries: [] }), send: async (text: string) => void sent.push(text) }
})

When(
  'the human answers {string} with {string}',
  async function (this: AnswerDeliveryWorld, requestId: string, answer: string): Promise<void> {
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })
    this.reply = await answerRequest({ workspaceId: 'w1', requestId, answer }, workspaceOf(this.worktree), this.agents)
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

Then('no send is recorded', function (this: AnswerDeliveryWorld): void {
  assert.deepEqual(this.sent, [])
})

After(function (this: AnswerDeliveryWorld): void {
  if (this.root !== undefined && existsSync(this.root)) rmSync(this.root, { recursive: true, force: true })
})
