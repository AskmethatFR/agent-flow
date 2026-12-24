import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { join } from 'node:path'
import { Given, Then, When } from '@cucumber/cucumber'
import { createGetSnapshot } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { decisionOf, openPanel, selectStep, stepOf, writeDecisions, writePlan } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'
import { passingCiOf } from './passing-ci'

const stepTitle = 'Design'
const kinds = ['decision', 'step_event', 'question', 'deviation'] as const
const labels = ['Decision', 'Step', 'Question', 'Deviation'] as const

type TimedWorld = PanelWorld & { offsetMinutes?: number }

const writeTimedEntry = (world: PanelWorld, at: string): void => {
  world.expectedStep = stepTitle
  writePlan(world, {
    issue: '#376',
    title: 'Decision journal time',
    steps: [stepOf('s1', stepTitle)],
  })
  writeDecisions(world, [{ ...decisionOf('s1', 'Entry 1', 'because entry 1'), at }])
}

const daemonWithOffset = (world: PanelWorld, offsetMinutes?: number): void => {
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date('2026-11-07T14:01:44Z'),
    ciStatus: passingCiOf('678b2c7355d66c094c072c5dcc2cb8ec26d70c68'),
    home: join(world.root, 'home'),
    ...(offsetMinutes === undefined ? {} : { offsetMinutesAt: () => offsetMinutes }),
  })
  const handler: Handler = (input, { paseo }) =>
    getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
  world.daemon = { [getSnapshotRpc.name]: handler }
}

const writeEntries = (world: PanelWorld, entries: readonly { kind: string; role?: string; model?: string }[]): void => {
  world.expectedStep = stepTitle
  writePlan(world, {
    issue: '#375',
    title: 'Decision journal',
    steps: [stepOf('s1', stepTitle)],
  })
  writeDecisions(
    world,
    entries.map(({ kind, role = 'dev-a', model }, index) => ({
      ...decisionOf('s1', `Entry ${index + 1}`, `because entry ${index + 1}`, [], role),
      kind,
      model,
    })),
  )
}

Given('a step with an entry of kind {string}', function (this: PanelWorld, kind: string) {
  writeEntries(this, [{ kind }])
})

Given('a step with one entry of each kind', function (this: PanelWorld) {
  writeEntries(this, kinds.map((kind) => ({ kind })))
})

Given('a step with an entry logged by role {string}', function (this: PanelWorld, role: string) {
  writeEntries(this, [{ kind: 'decision', role }])
})

Given('a step with an entry logged with model {string}', function (this: PanelWorld, model: string) {
  writeEntries(this, [{ kind: 'decision', model }])
})

Given('a step with an entry that names no model', function (this: PanelWorld) {
  writeEntries(this, [{ kind: 'decision' }])
})

When('I select the step', async function (this: PanelWorld) {
  await openPanel(this)
  await selectStep(this, this.expectedStep)
})

Then('the step detail shows {string}', function (this: PanelWorld, copy: string) {
  const detail = this.panel.textsIn('step-detail')
  assert.ok(detail.includes(copy), JSON.stringify(detail))
})

Then('the entry shows the tag {string}', function (this: PanelWorld, label: string) {
  assert.ok(this.panel.textsIn('step-detail').includes(label), JSON.stringify(this.texts))
})

Then('no two of the four tags share the same styling', function (this: PanelWorld) {
  const styles = labels.map((label) => this.panel.textPropsOf(label).style)
  for (const [index, style] of styles.entries()) {
    assert.ok(style !== undefined, `${labels[index]} has no style`)
    for (const other of styles.slice(index + 1)) assert.notDeepEqual(style, other)
  }
})

Then('the entry shows the role {string} next to its kind tag', function (this: PanelWorld, role: string) {
  const detail = this.panel.textsIn('step-detail')
  const tagAt = detail.indexOf('Decision')
  assert.ok(tagAt >= 0, JSON.stringify(detail))
  assert.equal(detail[tagAt + 1], role === 'dev-a' ? 'Dev A' : role, JSON.stringify(detail))
})

Then('the entry shows the model {string}', function (this: PanelWorld, model: string) {
  const detail = this.panel.textsIn('step-detail')
  assert.ok(detail.includes(model), JSON.stringify(detail))
})

Then('the entry shows no model and no placeholder in its place', function (this: PanelWorld) {
  const detail = this.panel.textsIn('step-detail')
  const roleAt = detail.indexOf('Dev A')
  assert.ok(roleAt >= 0, JSON.stringify(detail))
  assert.equal(detail[roleAt + 1], 'Confidence: high', JSON.stringify(detail))
  assert.equal(detail.includes('null'), false, JSON.stringify(detail))
  assert.equal(detail.includes(''), false, JSON.stringify(detail))
})

Given('a step with an entry logged at {string}', function (this: TimedWorld, logged: string) {
  writeTimedEntry(this, logged)
})

Given('the host is {int} minutes from UTC at that instant', function (this: TimedWorld, offset: number) {
  this.offsetMinutes = offset
  daemonWithOffset(this, offset)
})

Given('a step with an entry whose logged time is not a readable instant', function (this: TimedWorld) {
  writeTimedEntry(this, 'not-a-readable-instant')
  daemonWithOffset(this, 0)
})

Given('the host gives no offset from UTC', function (this: TimedWorld) {
  daemonWithOffset(this)
})

Then('the entry shows the time {string}', function (this: PanelWorld, shown: string) {
  const detail = this.panel.textsIn('step-detail')
  assert.ok(detail.includes(shown), JSON.stringify(detail))
})

Then('the entry is listed with its title', function (this: PanelWorld) {
  const detail = this.panel.textsIn('step-detail')
  assert.ok(detail.includes('Entry 1'), JSON.stringify(detail))
})

Then('the entry shows no time', function (this: PanelWorld) {
  const detail = this.panel.textsIn('step-detail')
  assert.equal(detail.some((text) => /^\d{2}:\d{2}$/.test(text)), false, JSON.stringify(detail))
  assert.equal(detail.includes('null'), false, JSON.stringify(detail))
})
