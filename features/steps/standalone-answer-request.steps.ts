import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { validateResponses } from '@agent-flow/core/contracts'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { readSnapshotFiles } from '@agent-flow/daemon/snapshot'
import { createAnswerRequest, createLocalOperatorGate } from '../../local/src/answer-request/index'
import type { AnswerReply } from '../../local/src/answer-request/index'
import { createLocalWorktreeSource } from '@agent-flow/local/active-issues'
import type { LocalWorktreeDescriptor } from '@agent-flow/local/active-issues'

type StandaloneAnswerWorld = {
  root: string
  source: ReturnType<typeof createLocalWorktreeSource>
  answerRequest: ReturnType<typeof createAnswerRequest>
  reply: AnswerReply
  confirmation: string
  answer: string
  requestsPath: string
  pending: string
  responsesPath: string
  earlier: string
  active: string
  snapshot: ReturnType<typeof buildSnapshot>
}

const answeredAt = new Date('2026-12-01T10:00:00.000Z')
const now = () => answeredAt
const projectId = 'project-current'
const earlier = `${[
  JSON.stringify({ id: 'r-earlier-1', at: '2026-12-01T09:00:00.000Z', answer: 'First answer' }),
  JSON.stringify({ id: 'r-earlier-2', at: '2026-12-01T09:30:00.000Z', answer: 'Second answer' }),
].join('\n')}\n`

const descriptorOf = (id: string, worktreeRoot: string): LocalWorktreeDescriptor => ({
  id,
  projectId,
  status: 'running',
  worktreeRoot,
})

const worktreeOf = (root: string, name: string): string => {
  const worktree = join(root, name)
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  return worktree
}

Given('an authenticated operator, a pending request and two existing response lines', function (
  this: StandaloneAnswerWorld,
): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-answer-request-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active')
  const requestLine = JSON.stringify({
    id: 'r-1',
    at: '2026-12-01T09:45:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which database?',
    blocking: true,
  })
  writeFileSync(join(active, '.agent-flow', 'requests.jsonl'), `${requestLine}\n`)
  this.responsesPath = join(active, '.agent-flow', 'responses.jsonl')
  this.earlier = earlier
  writeFileSync(this.responsesPath, this.earlier)
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
  this.answerRequest = createAnswerRequest({ io: fs, now })
})

Given('an authenticated operator, a pending request and a multiline answer', function (
  this: StandaloneAnswerWorld,
): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-answer-request-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active')
  const requestLine = JSON.stringify({
    id: 'r-1',
    at: '2026-12-01T09:45:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which database?',
    blocking: true,
  })
  this.pending = `${requestLine}\n`
  this.requestsPath = join(active, '.agent-flow', 'requests.jsonl')
  writeFileSync(this.requestsPath, this.pending)
  this.responsesPath = join(active, '.agent-flow', 'responses.jsonl')
  this.earlier = earlier
  writeFileSync(this.responsesPath, this.earlier)
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
  this.answerRequest = createAnswerRequest({ io: fs, now })
  this.answer = 'Use Postgres\nUse SQLite'
})

When('the operator sends that answer', async function (this: StandaloneAnswerWorld): Promise<void> {
  this.reply = await this.answerRequest(
    { workspaceId: 'w-active', requestId: 'r-1', answer: this.answer },
    this.source,
    createLocalOperatorGate(true),
  )
})

Then('"invalid-answer" is returned and no file changes', function (this: StandaloneAnswerWorld): void {
  assert.deepEqual(this.reply, { kind: 'refused', reason: 'invalid-answer' })
  assert.equal(readFileSync(this.requestsPath, 'utf8'), this.pending)
  assert.equal(readFileSync(this.responsesPath, 'utf8'), this.earlier)
})

Given('a pending request', function (this: StandaloneAnswerWorld): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-answer-request-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active')
  const requestLine = JSON.stringify({
    id: 'r-1',
    at: '2026-12-01T09:45:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which database?',
    blocking: true,
  })
  this.pending = `${requestLine}\n`
  this.requestsPath = join(active, '.agent-flow', 'requests.jsonl')
  writeFileSync(this.requestsPath, this.pending)
  this.responsesPath = join(active, '.agent-flow', 'responses.jsonl')
  this.earlier = earlier
  writeFileSync(this.responsesPath, this.earlier)
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
  this.answerRequest = createAnswerRequest({ io: fs, now })
})

When('an unauthenticated caller answers it', async function (
  this: StandaloneAnswerWorld,
): Promise<void> {
  this.reply = await this.answerRequest(
    { workspaceId: 'w-active', requestId: 'r-1', answer: 'Use Postgres' },
    this.source,
    createLocalOperatorGate(false),
  )
})

Then('the answer is refused as unauthenticated and no file changes', function (
  this: StandaloneAnswerWorld,
): void {
  assert.deepEqual(this.reply, { kind: 'refused', reason: 'unauthenticated' })
  assert.equal(readFileSync(this.requestsPath, 'utf8'), this.pending)
  assert.equal(readFileSync(this.responsesPath, 'utf8'), this.earlier)
})

Given('the standalone host saved an answer for a blocked agent', async function (
  this: StandaloneAnswerWorld,
): Promise<void> {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-answer-request-')))
  const current = worktreeOf(this.root, 'current')
  this.active = worktreeOf(this.root, 'active')
  const requestLine = JSON.stringify({
    id: 'r-1',
    at: '2026-12-01T09:45:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which database?',
    blocking: true,
  })
  writeFileSync(join(this.active, '.agent-flow', 'requests.jsonl'), `${requestLine}\n`)
  this.responsesPath = join(this.active, '.agent-flow', 'responses.jsonl')
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    { ...descriptorOf('w-active', this.active), status: 'needs_input' },
  ])
  this.answerRequest = createAnswerRequest({ io: fs, now })
  this.reply = await this.answerRequest(
    { workspaceId: 'w-active', requestId: 'r-1', answer: 'Use Postgres' },
    this.source,
    createLocalOperatorGate(true),
  )
  assert.deepEqual(this.reply, { kind: 'answered', delivered: false })
})

When('the operator answers the request', async function (this: StandaloneAnswerWorld): Promise<void> {
  this.reply = await this.answerRequest(
    { workspaceId: 'w-active', requestId: 'r-1', answer: 'Use Postgres' },
    this.source,
    createLocalOperatorGate(true),
  )
  this.confirmation =
    this.reply.kind === 'answered' && !this.reply.delivered
      ? 'Answer saved. The agent was not woken.'
      : ''
})

When('the agent next polls responses.jsonl', function (this: StandaloneAnswerWorld): void {
  this.snapshot = buildSnapshot(
    readSnapshotFiles({ io: fs, home: join(this.root, 'home') }, this.active),
    now(),
  )
})

Then('one valid line is appended, earlier lines stay unchanged, and {string} is shown', function (
  this: StandaloneAnswerWorld,
  message: string,
): void {
  const contents = readFileSync(this.responsesPath, 'utf8')
  assert.ok(contents.startsWith(this.earlier))
  const appended = contents.slice(this.earlier.length)
  assert.equal(
    appended,
    `${JSON.stringify({ id: 'r-1', at: answeredAt.toISOString(), answer: 'Use Postgres' })}\n`,
  )
  assert.deepEqual(validateResponses(appended), { accepted: true })
  assert.deepEqual(this.reply, { kind: 'answered', delivered: false })
  assert.equal(this.confirmation, message)
})

Then('the saved answer is read and the request leaves the pending queue', function (
  this: StandaloneAnswerWorld,
): void {
  const contents = readFileSync(this.responsesPath, 'utf8')
  assert.deepEqual(validateResponses(contents), { accepted: true })
  assert.ok(contents.includes('"answer":"Use Postgres"'))
  assert.deepEqual(this.snapshot.queue, [])
})

After(function (this: StandaloneAnswerWorld): void {
  if (this.root !== undefined) rmSync(this.root, { recursive: true, force: true })
})
