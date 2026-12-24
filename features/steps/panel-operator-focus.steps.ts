import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { act } from 'react'
import { answerRequestRpc } from '../../panel/shared/answer-rpc.ts'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc.ts'
import { getRunningAgentsRpc } from '../../panel/shared/agent-selection-rpc.ts'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { openPanel, stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const NOW = new Date('2026-12-24T12:00:00Z')

const snapshotOf = (options: readonly string[] = []) =>
  buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#403',
        title: 'Operator focus',
        steps: [stepOf('s1', 'Answer the request', 'in_progress', '2026-12-24T11:00:00Z')],
      }),
      requests: JSON.stringify({
        id: 'r-1',
        at: '2026-12-24T11:00:00Z',
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: 'Which database?',
        options,
        blocking: true,
      }),
    },
    NOW,
  )

Given(
  'a compact panel with a summary, a pending request, agent choices, an issue card and an Agents card',
  function (this: PanelWorld): void {
    const snapshot = snapshotOf()
    assert.ok(snapshot.summary !== undefined)
    assert.ok(snapshot.agents !== undefined && snapshot.agents.length > 0)
    assert.equal(snapshot.queue.length, 1)
    this.compact = true
    this.daemon = {
      [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }),
      [getRunningAgentsRpc.name]: async () => ({
        kind: 'running-agents',
        choices: [{ workspaceId: 'w7', label: 'Running agent · w7', state: 'running' }],
      }),
      [getActiveIssuesRpc.name]: async () => ({
        kind: 'active-issues',
        scope: 'current-project',
        entries: [{ workspaceId: 'w8', snapshot: { ...snapshot, title: 'Issue card title' }, attention: 'progressing' }],
        omittedActiveIssues: 0,
        attentionRefresh: 'poll',
      }),
    }
  },
)

Then(
  'the summary and To decide render above the agent picker, issue card and Agents card',
  function (this: PanelWorld): void {
    const texts = this.panel.texts()
    const summaryAt = texts.indexOf('Operator focus')
    const toDecideAt = texts.indexOf('To decide')
    assert.ok(summaryAt >= 0, JSON.stringify(texts))
    assert.ok(toDecideAt > summaryAt, JSON.stringify(texts))
    for (const text of ['Running agent · w7', 'Issue card title', 'Agents']) {
      assert.ok(texts.indexOf(text) > toDecideAt, `${text} in ${JSON.stringify(texts)}`)
    }
  },
)

type OperatorFocusWorld = PanelWorld & { releaseAnswer?: (reply: unknown) => void }

const openWithAnswer = async (world: PanelWorld, answer: string): Promise<void> => {
  const snapshot = snapshotOf()
  world.daemon = { ...world.daemon, [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(world)
  await world.panel.changeText('answer-r-1', answer)
}

Given('a pending request with a valid answer', async function (this: OperatorFocusWorld): Promise<void> {
  this.daemon = {
    [answerRequestRpc.name]: async () =>
      new Promise((resolve) => {
        this.releaseAnswer = resolve
      }),
  }
  await openWithAnswer(this, 'Use Postgres')
})

When('the operator sends the answer', async function (this: PanelWorld): Promise<void> {
  await this.panel.pressId('send-r-1')
})

Then('the button reads "Sending…" while the send is pending', function (this: PanelWorld): void {
  assert.ok(this.panel.texts().includes('Sending…'), JSON.stringify(this.panel.texts()))
})

Then('once answered the button is disabled', async function (this: OperatorFocusWorld): Promise<void> {
  const release = this.releaseAnswer
  assert.ok(release !== undefined)
  await act(async () => {
    release({ kind: 'answered', delivered: true })
  })
  assert.equal(this.panel.propsOf('send-r-1').disabled, true)
})

Given('a pending request with a blank answer', async function (this: PanelWorld): Promise<void> {
  this.daemon = {
    [answerRequestRpc.name]: async (input) => {
      this.answers = [...(this.answers ?? []), input]
      return { kind: 'answered', delivered: true }
    },
  }
  await openWithAnswer(this, '   ')
})

When('the operator presses Send', async function (this: PanelWorld): Promise<void> {
  await this.panel.pressId('send-r-1')
})

Then('no answer is saved for the request', function (this: PanelWorld): void {
  assert.deepEqual(this.answers ?? [], [])
})

Then('the answer field remains editable', function (this: PanelWorld): void {
  assert.notEqual(this.panel.propsOf('answer-r-1').editable, false)
  assert.equal(this.panel.valueOf('answer-r-1'), '   ')
})

Given('a pending request with two offered options', async function (this: PanelWorld): Promise<void> {
  const snapshot = snapshotOf(['Option A', 'Option B'])
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(this)
})

When('the operator picks one option', async function (this: PanelWorld): Promise<void> {
  await this.panel.press('Option B')
})

Then('that option is marked selected', function (this: PanelWorld): void {
  assert.deepEqual(this.panel.pressablePropsOf('Option B').accessibilityState, { selected: true })
  assert.deepEqual(this.panel.pressablePropsOf('Option A').accessibilityState, { selected: false })
})

Given('a phone with its keyboard open and a valid answer entered', async function (this: PanelWorld): Promise<void> {
  this.compact = true
  const now = new Date('2026-12-24T12:00:00Z')
  this.now = now
  const snapshot = buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#403',
        title: 'Operator focus',
        steps: [stepOf('s1', 'Answer the request', 'in_progress', '2026-12-24T11:00:00Z')],
      }),
      requests: JSON.stringify({
        id: 'r-1',
        at: '2026-12-24T11:00:00Z',
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: 'Which database?',
        options: [],
        blocking: true,
      }),
    },
    now,
  )
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(this)
  await this.panel.changeText('answer-r-1', 'Use Postgres')
})

When('the operator taps Send once', async function (this: PanelWorld): Promise<void> {
  assert.equal(this.panel.propsOf('panel-scroll').keyboardShouldPersistTaps, 'handled')
  await this.panel.pressId('send-r-1')
  this.texts = this.panel.texts()
})

Then('one answer is saved and its reply is shown', function (this: PanelWorld): void {
  assert.deepEqual(this.answers, [{ workspaceId: 'w1', requestId: 'r-1', answer: 'Use Postgres' }])
  assert.ok(this.texts.includes('Answer sent.'), JSON.stringify(this.texts))
})
