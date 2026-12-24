import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { openPanel, stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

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
