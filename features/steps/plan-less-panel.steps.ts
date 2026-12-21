import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Given, Then } from '@cucumber/cucumber'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { stepOf, writePlan, writeRequests } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

// A worktree with an empty .agent-flow directory: the daemon reads it as plan-less, with no request and no error.
const planLessWorktree = (world: PanelWorld): void => {
  world.root = realpathSync(mkdtempSync(join(tmpdir(), 'plan-less-panel-')))
  mkdirSync(join(world.root, '.agent-flow'))
}

Given(
  'the snapshot has no issue, no steps, no request and no error, and the layout is {word}',
  function (this: PanelWorld, layout: string): void {
    planLessWorktree(this)
    this.compact = layout === 'compact'
  },
)

// The requests file is a directory, so the daemon flags the requests unreadable.
Given(
  'the snapshot has no issue, no steps and no request, and the requests are flagged unreadable',
  function (this: PanelWorld): void {
    planLessWorktree(this)
    mkdirSync(join(this.root, '.agent-flow', 'requests.jsonl'))
  },
)

Given('the snapshot has issue {string} with steps and an empty queue', function (this: PanelWorld, issue: string): void {
  writePlan(this, { issue, title: 'Add login', steps: [stepOf('s1', 'Write tests'), stepOf('s2', 'Implement')] })
})

const emptySnapshot = {
  issue: null,
  title: null,
  steps: [],
  currentStepId: null,
  currentAgent: null,
  ci: null,
  unattachedFacts: [],
  omittedUnattachedFacts: 0,
  queue: [],
  omittedRequests: 0,
  requestsUnreadable: false,
  errors: [],
}

// The daemon double answers the panel's snapshot call with this plan-less snapshot.
const replyWith = (world: PanelWorld, overrides: Record<string, unknown>): void => {
  world.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: { ...emptySnapshot, ...overrides } }) }
}

Given(
  'the snapshot has no issue and no steps, and one blocking request {string}',
  function (this: PanelWorld, text: string): void {
    planLessWorktree(this)
    writeRequests(this, [
      { id: 'r-1', at: '2026-11-02T09:00:00Z', step: 's1', role: 'dev-a', type: 'question', text, blocking: true },
    ])
  },
)

Given(
  'the snapshot has no issue and no steps, and the error {string}',
  function (this: PanelWorld, error: string): void {
    const [file = '', message = ''] = error.split(' · ')
    replyWith(this, { errors: [{ file, location: null, field: null, message }] })
  },
)

Given('the snapshot has no issue, {int} observed steps and no request', function (this: PanelWorld, count: number): void {
  const steps = Array.from({ length: count }, (_, index) => ({
    id: `o${index + 1}`,
    title: `Observed step ${index + 1}`,
    role: 'dev-a',
    status: 'done',
    origin: 'observed',
    timeSpent: null,
    decisions: [],
    omittedDecisions: 0,
    facts: [],
    omittedFacts: 0,
    ranTool: true,
  }))
  replyWith(this, { steps, stepSource: 'observed' })
})

Then(
  'the panel shows {string} with {string} and its Send button',
  function (this: PanelWorld, heading: string, request: string): void {
    for (const text of [heading, request, 'Send']) assert.ok(this.texts.includes(text), `missing ${text} in ${JSON.stringify(this.texts)}`)
  },
)

Then('no steps row shows', function (this: PanelWorld): void {
  assert.throws(() => this.panel.propsOf('plan-steps-row'))
})

Then('the {int} steps show with their role and title', function (this: PanelWorld, count: number): void {
  for (let index = 1; index <= count; index += 1) {
    assert.ok(this.texts.includes(`Observed step ${index}`), JSON.stringify(this.texts))
  }
  assert.equal(this.texts.filter((text) => text === 'dev-a').length, count, JSON.stringify(this.texts))
})

Then('no {string} shows', function (this: PanelWorld, copy: string): void {
  assert.ok(!this.texts.includes(copy), `unexpected ${copy} in ${JSON.stringify(this.texts)}`)
})

Then(
  'the panel shows {string} and no {string} heading and no {string}',
  function (this: PanelWorld, shown: string, heading: string, copy: string): void {
    assert.ok(this.texts.includes(shown), `missing ${shown} in ${JSON.stringify(this.texts)}`)
    assert.ok(!this.texts.includes(heading), `unexpected ${heading} in ${JSON.stringify(this.texts)}`)
    assert.ok(!this.texts.includes(copy), `unexpected ${copy} in ${JSON.stringify(this.texts)}`)
  },
)

Then('the panel shows {string} and {string}', function (this: PanelWorld, first: string, second: string): void {
  assert.ok(this.texts.includes(first) && this.texts.includes(second), JSON.stringify(this.texts))
})
