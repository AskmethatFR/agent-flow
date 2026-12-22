import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createGetActiveIssues, createLocalWorktreeSource } from '@agent-flow/local/active-issues'
import type { LocalWorktreeDescriptor } from '@agent-flow/local/active-issues'
import { createFollowIssue } from '../../local/src/issue-follow/follow-issue'
import type { FollowIssueReply } from '../../local/src/issue-follow/follow-issue'

type StandaloneIssueFollowWorld = {
  root: string
  source: ReturnType<typeof createLocalWorktreeSource>
  reply: FollowIssueReply
  currentReply: FollowIssueReply
  followById: (workspaceId: string) => Promise<FollowIssueReply>
  refreshFollowIssue: () => Promise<FollowIssueReply>
  planPath: string
  decisionsPath: string
  badLine: string
  sentinelPath: string
  sentinelUrl: string
}

const now = () => new Date('2026-12-01T10:00:00.000Z')
const projectId = 'project-current'

const descriptorOf = (id: string, worktreeRoot: string): LocalWorktreeDescriptor => ({
  id,
  projectId,
  status: 'running',
  worktreeRoot,
})

const worktreeOf = (root: string, name: string, plan?: unknown): string => {
  const worktree = join(root, name)
  const agentFlow = join(worktree, '.agent-flow')
  mkdirSync(agentFlow, { recursive: true })
  if (plan !== undefined) writeFileSync(join(agentFlow, 'plan.json'), JSON.stringify(plan))
  return worktree
}

const readablePlan = {
  issue: '#312',
  title: 'Add login',
  steps: [
    {
      id: 's1',
      title: 'Write tests',
      role: 'dev-a',
      status: 'done',
      origin: 'planned',
      startedAt: '2026-12-01T08:30:00.000Z',
      endedAt: '2026-12-01T09:00:00.000Z',
    },
    {
      id: 's2',
      title: 'Implement',
      role: 'dev-a',
      status: 'in_progress',
      origin: 'planned',
      startedAt: '2026-12-01T09:00:00.000Z',
      endedAt: null,
    },
    {
      id: 's3',
      title: 'Open PR',
      role: 'dev-a',
      status: 'todo',
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    },
  ],
}

const loggedDecision = {
  title: 'Use a Map',
  why: 'Lookups stay direct',
  rejected: ['Use a list'],
  role: 'architect',
  kind: 'decision',
  confidence: 'high',
}
const shownDecision = { ...loggedDecision, model: null, at: null }

const decisionLineOf = (title: string): string =>
  JSON.stringify({
    at: '2026-12-01T09:30:00.000Z',
    step: 's1',
    ...loggedDecision,
    title,
  })

const firstDecisionLine = decisionLineOf('Use a Map')
const replacedDecisionLine = decisionLineOf('Replace this line')
const lastDecisionLine = decisionLineOf('Keep valid data')
const refreshedDecisionLine = JSON.stringify({
  at: '2026-12-01T09:30:00.000Z',
  step: 's2',
  ...loggedDecision,
  title: 'Use a Queue',
})

Given('standalone Agent Flow lists an active issue with a readable plan', async function (
  this: StandaloneIssueFollowWorld,
): Promise<void> {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-issue-follow-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active', readablePlan)
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
  const getActiveIssues = createGetActiveIssues({ io: fs, now, home: join(this.root, 'home') })

  const listed = await getActiveIssues(this.source)

  assert.equal(listed.kind, 'active-issues')
  if (listed.kind !== 'active-issues') return
  assert.deepEqual(listed.entries, [{ workspaceId: 'w-active', title: 'Add login', attention: 'progressing' }])
})

Given('the issue has decisions on one step and none on another', function (
  this: StandaloneIssueFollowWorld,
): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-issue-follow-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active', readablePlan)
  writeFileSync(
    join(active, '.agent-flow', 'decisions.jsonl'),
    `${JSON.stringify({
      at: '2026-12-01T09:30:00.000Z',
      step: 's1',
      ...loggedDecision,
    })}\n`,
  )
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
})

Given('the operator follows an issue with readable run data', async function (
  this: StandaloneIssueFollowWorld,
): Promise<void> {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-issue-follow-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active', readablePlan)
  this.decisionsPath = join(active, '.agent-flow', 'decisions.jsonl')
  this.badLine = '{not json'
  writeFileSync(
    this.decisionsPath,
    `${firstDecisionLine}\n${replacedDecisionLine}\n${lastDecisionLine}\n`,
  )
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
  const followIssue = createFollowIssue({ io: fs, now, home: join(this.root, 'home') })
  this.refreshFollowIssue = () => followIssue({ workspaceId: 'w-active' }, this.source)

  this.reply = await this.refreshFollowIssue()

  assert.equal(this.reply.kind, 'issue-follow')
  if (this.reply.kind !== 'issue-follow') return
  assert.equal(this.reply.detail.steps[0]?.decisions.length, 3)
})

Given('the operator follows an issue with a current step and a logged decision', async function (
  this: StandaloneIssueFollowWorld,
): Promise<void> {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-issue-follow-')))
  const current = worktreeOf(this.root, 'current')
  const active = worktreeOf(this.root, 'active', readablePlan)
  this.planPath = join(active, '.agent-flow', 'plan.json')
  this.decisionsPath = join(active, '.agent-flow', 'decisions.jsonl')
  writeFileSync(this.decisionsPath, `${firstDecisionLine}\n`)
  this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
  const followIssue = createFollowIssue({ io: fs, now, home: join(this.root, 'home') })
  this.refreshFollowIssue = () => followIssue({ workspaceId: 'w-active' }, this.source)

  this.reply = await this.refreshFollowIssue()

  assert.equal(this.reply.kind, 'issue-follow')
  if (this.reply.kind !== 'issue-follow') return
  assert.equal(this.reply.detail.currentStepId, 's2')
  assert.deepEqual(this.reply.detail.steps[1]?.timeSpent, { label: '1 h', milliseconds: 3_600_000 })
  assert.deepEqual(this.reply.detail.steps[0]?.decisions, [shownDecision])
})

Given(
  'the operator follows one issue and an unadmitted descriptor carries sentinel path and repository URL',
  async function (this: StandaloneIssueFollowWorld): Promise<void> {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-issue-follow-')))
    const current = worktreeOf(this.root, 'current')
    const active = worktreeOf(this.root, 'active', readablePlan)
    const unadmitted = worktreeOf(this.root, 'unadmitted', {
      ...readablePlan,
      issue: '#316',
      title: 'Unadmitted issue',
    })
    this.sentinelPath = join(this.root, 'sentinel-path-7f3a')
    this.sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    this.source = createLocalWorktreeSource(descriptorOf('w-current', current), [
      descriptorOf('w-active', active),
      {
        ...descriptorOf('w-unadmitted', unadmitted),
        projectId: 'project-other',
        path: this.sentinelPath,
        repositoryUrl: this.sentinelUrl,
      },
    ])
    const followIssue = createFollowIssue({ io: fs, now, home: join(this.root, 'home') })
    this.followById = (workspaceId) => followIssue({ workspaceId }, this.source)
    this.reply = await this.followById('w-active')
    assert.equal(this.reply.kind, 'issue-follow')
    this.currentReply = this.reply
  },
)

When('the operator selects that issue', async function (this: StandaloneIssueFollowWorld): Promise<void> {
  const followIssue = createFollowIssue({ io: fs, now, home: join(this.root, 'home') })
  this.reply = await followIssue({ workspaceId: 'w-active' }, this.source)
})

When("the operator selects that descriptor's workspace id", async function (
  this: StandaloneIssueFollowWorld,
): Promise<void> {
  this.reply = await this.followById('w-unadmitted')
})

When('a decisions.jsonl line becomes malformed', async function (
  this: StandaloneIssueFollowWorld,
): Promise<void> {
  writeFileSync(this.decisionsPath, `${firstDecisionLine}\n${this.badLine}\n${lastDecisionLine}\n`)
  this.reply = await this.refreshFollowIssue()
})

When('its run data changes', async function (this: StandaloneIssueFollowWorld): Promise<void> {
  writeFileSync(
    this.planPath,
    JSON.stringify({
      issue: '#312',
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Write tests',
          role: 'dev-a',
          status: 'done',
          origin: 'planned',
          startedAt: '2026-12-01T08:30:00.000Z',
          endedAt: '2026-12-01T09:00:00.000Z',
        },
        {
          id: 's2',
          title: 'Implement',
          role: 'dev-a',
          status: 'done',
          origin: 'planned',
          startedAt: '2026-12-01T09:00:00.000Z',
          endedAt: '2026-12-01T09:30:00.000Z',
        },
        {
          id: 's3',
          title: 'Open PR',
          role: 'dev-a',
          status: 'in_progress',
          origin: 'planned',
          startedAt: '2026-12-01T09:30:00.000Z',
          endedAt: null,
        },
      ],
    }),
  )
  writeFileSync(this.decisionsPath, `${firstDecisionLine}\n${refreshedDecisionLine}\n`)
  this.reply = await this.refreshFollowIssue()
})

Then('its title, ordered steps, current step and time spent are shown', function (
  this: StandaloneIssueFollowWorld,
): void {
  assert.deepEqual(this.reply, {
    kind: 'issue-follow',
    detail: {
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Write tests',
          status: 'done',
          timeSpent: { label: '30 min', milliseconds: 1_800_000 },
          decisions: [],
        },
        {
          id: 's2',
          title: 'Implement',
          status: 'in_progress',
          timeSpent: { label: '1 h', milliseconds: 3_600_000 },
          decisions: [],
        },
        { id: 's3', title: 'Open PR', status: 'todo', timeSpent: null, decisions: [] },
      ],
      currentStepId: 's2',
      errors: [],
    },
  })
})

Then(
  'each decision shows its title, why, rejected options, role and confidence under its step; the other step says no decision was logged',
  function (this: StandaloneIssueFollowWorld): void {
    assert.deepEqual(this.reply, {
      kind: 'issue-follow',
      detail: {
        title: 'Add login',
        steps: [
          {
            id: 's1',
            title: 'Write tests',
            status: 'done',
            timeSpent: { label: '30 min', milliseconds: 1_800_000 },
            decisions: [shownDecision],
          },
          {
            id: 's2',
            title: 'Implement',
            status: 'in_progress',
            timeSpent: { label: '1 h', milliseconds: 3_600_000 },
            decisions: [],
          },
          { id: 's3', title: 'Open PR', status: 'todo', timeSpent: null, decisions: [] },
        ],
        currentStepId: 's2',
        errors: [],
      },
    })
  },
)

Then(
  'the next refresh shows the file-and-line error, keeps valid steps and decisions, and echoes neither the bad line nor a path',
  function (this: StandaloneIssueFollowWorld): void {
    assert.equal(this.reply.kind, 'issue-follow')
    if (this.reply.kind !== 'issue-follow') return
    assert.equal(this.reply.detail.title, 'Add login')
    assert.equal(this.reply.detail.currentStepId, 's2')
    assert.deepEqual(this.reply.detail.steps, [
      {
        id: 's1',
        title: 'Write tests',
        status: 'done',
        timeSpent: { label: '30 min', milliseconds: 1_800_000 },
        decisions: [shownDecision, { ...shownDecision, title: 'Keep valid data' }],
      },
      {
        id: 's2',
        title: 'Implement',
        status: 'in_progress',
        timeSpent: { label: '1 h', milliseconds: 3_600_000 },
        decisions: [],
      },
      { id: 's3', title: 'Open PR', status: 'todo', timeSpent: null, decisions: [] },
    ])
    assert.deepEqual(Reflect.get(this.reply.detail, 'errors'), [
      { file: 'decisions.jsonl', location: 2, field: null, message: 'is not valid JSON' },
    ])
    const serialized = JSON.stringify(this.reply)
    assert.equal(serialized.includes(this.badLine), false, 'the reply echoes the malformed line')
    assert.equal(serialized.includes(this.root), false, 'the reply discloses a host path')
  },
)

Then('without reselection its current step, time spent and decisions are updated', function (
  this: StandaloneIssueFollowWorld,
): void {
  assert.deepEqual(this.reply, {
    kind: 'issue-follow',
    detail: {
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Write tests',
          status: 'done',
          timeSpent: { label: '30 min', milliseconds: 1_800_000 },
          decisions: [shownDecision],
        },
        {
          id: 's2',
          title: 'Implement',
          status: 'done',
          timeSpent: { label: '30 min', milliseconds: 1_800_000 },
          decisions: [{ ...shownDecision, title: 'Use a Queue' }],
        },
        {
          id: 's3',
          title: 'Open PR',
          status: 'in_progress',
          timeSpent: { label: '30 min', milliseconds: 1_800_000 },
          decisions: [],
        },
      ],
      currentStepId: 's3',
      errors: [],
    },
  })
})

Then(
  '"unknown-worktree" is returned, the current detail is unchanged and neither sentinel is disclosed',
  function (this: StandaloneIssueFollowWorld): void {
    assert.deepEqual(this.reply, { kind: 'refused', reason: 'unknown-worktree' })
    assert.equal(this.currentReply.kind, 'issue-follow')
    if (this.currentReply.kind !== 'issue-follow') return
    assert.equal(this.currentReply.detail.title, 'Add login')
    assert.equal(this.currentReply.detail.currentStepId, 's2')
    assert.equal(this.currentReply.detail.steps.length, 3)
    const serialized = JSON.stringify(this.reply)
    assert.equal(serialized.includes(this.sentinelPath), false, 'the reply discloses a host path')
    assert.equal(serialized.includes(this.sentinelUrl), false, 'the reply discloses a repository URL')
  },
)

After(function (this: StandaloneIssueFollowWorld): void {
  if (this.root !== undefined) rmSync(this.root, { recursive: true, force: true })
})
