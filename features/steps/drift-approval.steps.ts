import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import { act } from 'react-test-renderer'
import { After, Before, Given, Then } from '@cucumber/cucumber'
import { digestOf } from '@agent-flow/core/drift'
import { createAnswerRequest } from '@agent-flow/daemon/answer'
import type { AnswerAgents, AnswerReply } from '@agent-flow/daemon/answer'
import { createGetSnapshot } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { answerRequestRpc } from '../../panel/shared/answer-rpc.ts'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { itemIdOf, stepOf, writePlan } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'
import { passingCiOf } from './passing-ci.ts'

// The fields "the reply is" (answer-delivery.steps.ts) reads are set by the answer handler below.
type ApprovalWorld = PanelWorld & {
  // The home of this scenario's daemon: a folder it created, never the real home.
  home: string
  responsesAtSend: string
  reply: AnswerReply
  sends: unknown[]
}

const title = 'Refactor the logger'

const agentFlowOf = (world: ApprovalWorld): string => join(world.root, '.agent-flow')
const responsesOf = (world: ApprovalWorld): string => join(agentFlowOf(world), 'responses.jsonl')
const textOf = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '')

// The answer record the daemon keeps in the worktree's host state folder, outside the worktree.
const recordOf = (world: ApprovalWorld): string =>
  join(
    world.home,
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(world.root).digest('hex'),
    'answers.jsonl',
  )

const linesWith = (text: string, id: string): { id: string; answer: string }[] =>
  text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { id: string; answer: string })
    .filter((line) => line.id === id)

// The panel talks to the real daemon handlers, with this scenario's home; no agent is on the worktree.
Before({ tags: '@feature:drift-approval' }, function (this: ApprovalWorld) {
  this.home = realpathSync(mkdtempSync(join(tmpdir(), 'drift-approval-home-')))
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date(),
    ciStatus: passingCiOf('678b2c7355d66c094c072c5dcc2cb8ec26d70c68'),
    home: this.home,
  })
  const answerRequest = createAnswerRequest({ io: fs, now: () => new Date(), home: this.home })
  const snapshot: Handler = (input, { paseo }) =>
    getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
  const answer: Handler = async (input, { paseo }) => {
    this.responsesAtSend = textOf(responsesOf(this))
    this.sends = []
    this.reply = await answerRequest(input, paseo.workspaces as WorkspaceSource, paseo.agents as AnswerAgents)
    return this.reply
  }
  this.daemon = { [getSnapshotRpc.name]: snapshot, [answerRequestRpc.name]: answer }
})

After({ tags: '@feature:drift-approval' }, function (this: ApprovalWorld) {
  rmSync(this.home, { recursive: true, force: true })
})

// The step joins the plan a preceding Given wrote, or a plan of its own with "s2" in progress.
Given('a detected drift item {string} on {string}', function (this: ApprovalWorld, id: string, step: string) {
  assert.match(id, /^drift:added_step:[0-9a-f]{32}$/)
  // The scenario names a drift id; no step id has that digest, so it stands for the id the detector computes.
  this.itemIds = new Map([[id, `drift:added_step:${digestOf(step)}`]])
  const proposed = { ...stepOf(step, title), origin: 'proposed' }
  if (this.root === undefined) {
    writePlan(this, { issue: '#219', title: 'Drift approval', steps: [stepOf('s2', 'Implement', 'in_progress', '2026-11-02T09:00:00Z'), proposed] })
    return
  }
  const planPath = join(agentFlowOf(this), 'plan.json')
  const plan = JSON.parse(readFileSync(planPath, 'utf8')) as { steps: unknown[] }
  writeFileSync(planPath, JSON.stringify({ ...plan, steps: [...plan.steps, proposed] }))
})

Given('the host record holds no answer for {string}', function (this: ApprovalWorld, id: string) {
  assert.deepEqual(linesWith(textOf(recordOf(this)), itemIdOf(this, id)), [])
})

const appendByHand = (world: ApprovalWorld, id: string, answer: string): void => {
  appendFileSync(responsesOf(world), `${JSON.stringify({ id: itemIdOf(world, id), at: '2026-11-02T11:00:00Z', answer })}\n`)
}

Given(
  'a line with the id {string} and the answer {string} was appended to responses.jsonl by hand',
  function (this: ApprovalWorld, id: string, answer: string) {
    appendByHand(this, id, answer)
  },
)

Given('a line with the id {string} was appended to responses.jsonl by hand', function (this: ApprovalWorld, id: string) {
  appendByHand(this, id, 'Approve')
})

Then(
  'responses.jsonl holds one new line with the id {string} and the answer {string}',
  function (this: ApprovalWorld, id: string, answer: string) {
    const text = textOf(responsesOf(this))
    assert.ok(text.startsWith(this.responsesAtSend), text)
    const added = text.slice(this.responsesAtSend.length)
    assert.ok(added.endsWith('\n') && !added.slice(0, -1).includes('\n'), added)
    assert.deepEqual(linesWith(added, itemIdOf(this, id)).map((line) => line.answer), [answer])
  },
)

Then('the host record holds the answer {string} for {string}', function (this: ApprovalWorld, answer: string, id: string) {
  assert.deepEqual(linesWith(textOf(recordOf(this)), itemIdOf(this, id)).map((line) => line.answer), [answer])
})

const listed = (world: ApprovalWorld, id: string): boolean => {
  const shown = world.texts.includes(`Detected: ${title}`)
  let button = true
  try {
    world.panel.propsOf(`send-${itemIdOf(world, id)}`)
  } catch {
    button = false
  }
  assert.equal(shown, button, JSON.stringify(world.texts))
  return shown
}

Then('the next poll no longer lists {string}', async function (this: ApprovalWorld, id: string) {
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.texts = this.panel.texts()
  assert.equal(listed(this, id), false, JSON.stringify(this.texts))
})

Then('the To decide queue still lists {string}', function (this: ApprovalWorld, id: string) {
  assert.equal(listed(this, id), true, JSON.stringify(this.texts))
})
