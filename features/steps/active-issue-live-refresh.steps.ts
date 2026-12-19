import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import { act } from 'react-test-renderer'
import { Given, Then, When } from '@cucumber/cucumber'
import { createGetActiveIssues } from '@agent-flow/daemon/active-issues'
import type { ActiveIssueDescriptor, ActiveIssueSource } from '@agent-flow/daemon/active-issues'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { openPanel, pushWorkspaceChange } from '../support/panel-host'
import type { PanelWorld } from '../support/panel-host'

type Live = {
  waiting: boolean
  done: boolean
  calls: number
  push: boolean
}

type LiveWorld = PanelWorld & { live?: Live }

type Bound = {
  root: string
  visibleWorktree: string
  entries: ActiveIssueDescriptor[]
  readings: number[]
  activeCalls: number
}

type BoundWorld = LiveWorld & { bound?: Bound }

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
  const live: Live = { waiting: false, done: false, calls: 0, push: false }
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
      attentionRefresh: 'poll',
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
      attentionRefresh: 'poll',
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

const boundPlan = (): string =>
  JSON.stringify({
    issue: '#42',
    title: 'Active issue',
    steps: [
      {
        id: 's1',
        title: 'Implementation',
        role: 'dev-a',
        status: 'in_progress',
        origin: 'planned',
        startedAt: '2026-12-01T09:00:00.000Z',
        endedAt: null,
      },
    ],
  })

const blockingRequestLine = JSON.stringify({
  id: 'r-bound',
  at: '2026-12-01T09:10:00.000Z',
  step: 's1',
  role: 'dev-a',
  type: 'question',
  text: 'Which table?',
  options: ['orders', 'invoices'],
  blocking: true,
})

const writeBoundWorktree = (worktree: string): void => {
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  writeFileSync(join(worktree, '.agent-flow', 'plan.json'), boundPlan())
}

const boundDescriptor = (id: string, worktreeRoot: string): ActiveIssueDescriptor => ({
  id,
  projectId: 'project-current',
  status: 'running',
  project: { checkout: { worktreeRoot } },
})

Given('the panel is polling active issues', async function (this: BoundWorld): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'active-issue-live-refresh-')))
  this.root = root
  const currentWorktree = join(root, 'current')
  mkdirSync(join(currentWorktree, '.agent-flow'), { recursive: true })
  const visibleWorktree = join(root, 'visible')
  writeBoundWorktree(visibleWorktree)
  const current = boundDescriptor('w1', currentWorktree)
  const entries = [boundDescriptor('w-visible', visibleWorktree)]
  const readings = [0, 1_000]
  let lastReading = 1_000
  const clock = (): number => {
    const next = readings.shift()
    if (next !== undefined) lastReading = next
    return lastReading
  }
  const bound: Bound = { root, visibleWorktree, entries, readings, activeCalls: 0 }
  this.bound = bound
  const source: ActiveIssueSource = {
    ref: () => ({ refresh: async () => current }),
    list: async () => ({ entries: bound.entries }),
  }
  const getActiveIssues = createGetActiveIssues({
    io: fs,
    now: () => new Date('2026-12-01T10:00:00.000Z'),
    home: join(root, 'home'),
    clock,
  })
  this.daemon = {
    [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: snapshot(null, null) }),
    [getActiveIssuesRpc.name]: async (input) => {
      bound.activeCalls += 1
      return getActiveIssues(input, source)
    },
  }
  await openPanel(this)
  assert.equal(bound.activeCalls, 1)
})

When(
  /^(elapsed discovery exceeds two seconds|discovery returns twenty entries and reports one omitted active issue)$/,
  async function (this: BoundWorld, failure: string): Promise<void> {
    const bound = this.bound
    assert.ok(bound, 'the panel is not polling active issues')
    if (failure === 'elapsed discovery exceeds two seconds') {
      bound.readings.push(1_000, 3_001)
    } else {
      for (let index = 2; index <= 21; index += 1) {
        const worktree = join(bound.root, `active-${index}`)
        writeBoundWorktree(worktree)
        bound.entries.push(boundDescriptor(`w-active-${index}`, worktree))
      }
    }
    const callsBefore = bound.activeCalls
    await tickTwoSeconds()
    this.texts = this.panel.texts()
    assert.equal(bound.activeCalls, callsBefore + 1, JSON.stringify(this.texts))
  },
)

Then(
  'later attention arrives by push refresh, with no polling before the workspace changes',
  async function (this: BoundWorld): Promise<void> {
    const bound = this.bound
    assert.ok(bound, 'the panel is not polling active issues')
    const callsAfterFailure = bound.activeCalls
    await tickTwoSeconds()
    await tickTwoSeconds()
    await tickTwoSeconds()
    assert.equal(bound.activeCalls, callsAfterFailure, 'the panel polled before the workspace changed')

    writeFileSync(join(bound.visibleWorktree, '.agent-flow', 'requests.jsonl'), `${blockingRequestLine}\n`)
    await pushWorkspaceChange(this)
    this.texts = this.panel.texts()
    assert.equal(bound.activeCalls, callsAfterFailure + 1, JSON.stringify(this.texts))
    assert.ok(this.texts.includes('Waiting on you'), JSON.stringify(this.texts))
  },
)

Given(
  'polling has expired and push refresh is active for an issue with an unfinished plan step',
  async function (this: LiveWorld): Promise<void> {
    await openLivePanel(this, (live) => ({
      kind: 'active-issues',
      scope: 'current-project',
      entries: live.done
        ? []
        : [{ workspaceId: 'w8', snapshot: snapshot('#43', 'Fix queue', [planStep('in_progress')]), attention: 'progressing' }],
      omittedActiveIssues: 0,
      attentionRefresh: 'push',
    }))
    assert.ok(this.live, 'the panel is not open')
    assert.ok(this.texts.includes('#43'), JSON.stringify(this.texts))
    await tickTwoSeconds()
    assert.equal(this.live.calls, 1, 'the panel polled after expiry')
  },
)

When('a push refresh reports every plan step {string}', async function (this: LiveWorld, status: string): Promise<void> {
  assert.ok(this.live, 'the panel is not open')
  assert.equal(status, 'done')
  const callsBefore = this.live.calls
  this.live.done = true
  await pushWorkspaceChange(this)
  this.texts = this.panel.texts()
  assert.equal(this.live.calls, callsBefore + 1, JSON.stringify(this.texts))
})

Then('the strip no longer lists that issue', function (this: LiveWorld): void {
  assert.ok(this.live, 'the panel is not open')
  assert.equal(this.texts.includes('#43'), false, JSON.stringify(this.texts))
  assert.ok(this.texts.includes('No active issues.'), JSON.stringify(this.texts))
})
