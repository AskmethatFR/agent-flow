import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { act } from 'react-test-renderer'
import { Given, Then, When } from '@cucumber/cucumber'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { openPanel } from '../support/panel-host'
import type { PanelWorld } from '../support/panel-host'

type Live = {
  waiting: boolean
  done: boolean
  calls: number
}

type LiveWorld = PanelWorld & { live?: Live }

const snapshot = (issue: string | null, title: string | null, steps: unknown[] = []) => ({
  issue,
  title,
  steps,
  currentStepId: null,
  currentAgent: null,
  ci: null,
  unattachedFacts: [],
  omittedUnattachedFacts: 0,
  queue: [],
  omittedRequests: 0,
  requestsUnreadable: false,
  errors: [],
})

const planStep = (status: string) => ({
  id: 's1',
  title: 'Implement',
  role: 'dev-a',
  status,
  origin: 'planned',
  timeSpent: null,
  decisions: [],
  omittedDecisions: 0,
  facts: [],
  omittedFacts: 0,
  ranTool: false,
})

const twentyIssues = (waiting: boolean) =>
  Array.from({ length: 20 }, (_, index) => {
    const number = index + 1
    return {
      workspaceId: `w${number}`,
      snapshot: snapshot(`#${number}`, `Issue ${number}`),
      attention: number === 1 && waiting ? 'waiting_on_you' : 'progressing',
    }
  })

const openLivePanel = async (world: LiveWorld, reply: (live: Live) => unknown): Promise<void> => {
  const live: Live = { waiting: false, done: false, calls: 0 }
  world.live = live
  world.daemon = {
    [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: snapshot(null, null) }),
    [getActiveIssuesRpc.name]: async () => {
      live.calls += 1
      return reply(live)
    },
  }
  await openPanel(world)
}

const tickTwoSeconds = async (): Promise<void> => {
  await act(async () => {
    mock.timers.tick(2_000)
  })
}

Given(
  'the panel is open with twenty active issues and discovery rounds complete within two seconds',
  async function (this: LiveWorld): Promise<void> {
    await openLivePanel(this, (live) => ({
      kind: 'active-issues',
      scope: 'current-project',
      entries: twentyIssues(live.waiting),
      omittedActiveIssues: 0,
    }))
  },
)

Given(
  'the panel is open with an active issue whose plan has an unfinished step',
  async function (this: LiveWorld): Promise<void> {
    await openLivePanel(this, (live) => ({
      kind: 'active-issues',
      scope: 'current-project',
      entries: live.done
        ? []
        : [{ workspaceId: 'w8', snapshot: snapshot('#43', 'Fix queue', [planStep('in_progress')]), attention: 'progressing' }],
      omittedActiveIssues: 0,
    }))
  },
)

When('one issue starts waiting on you', function (this: LiveWorld): void {
  assert.ok(this.live, 'the panel is not open')
  this.live.waiting = true
})

When("the issue's last unfinished plan step is marked {string}", function (this: LiveWorld, status: string): void {
  assert.ok(this.live, 'the panel is not open')
  assert.equal(status, 'done')
  this.live.done = true
})

Then(
  'the next two-second poll shows {string} without reopening the panel',
  async function (this: LiveWorld, label: string): Promise<void> {
    assert.ok(this.live, 'the panel is not open')
    assert.equal(this.texts.includes(label), false, JSON.stringify(this.texts))
    const callsBefore = this.live.calls
    await tickTwoSeconds()
    this.texts = this.panel.texts()
    assert.equal(this.live.calls, callsBefore + 1, JSON.stringify(this.texts))
    assert.ok(this.texts.includes(label), JSON.stringify(this.texts))
    assert.equal(this.texts.filter((text) => /^#\d+$/.test(text)).length, 20, JSON.stringify(this.texts))
  },
)

Then('the next two-second poll no longer lists that issue', async function (this: LiveWorld): Promise<void> {
  assert.ok(this.live, 'the panel is not open')
  assert.ok(this.texts.includes('#43'), JSON.stringify(this.texts))
  const callsBefore = this.live.calls
  await tickTwoSeconds()
  this.texts = this.panel.texts()
  assert.equal(this.live.calls, callsBefore + 1, JSON.stringify(this.texts))
  assert.equal(this.texts.includes('#43'), false, JSON.stringify(this.texts))
  assert.ok(this.texts.includes('No active issues.'), JSON.stringify(this.texts))
})
