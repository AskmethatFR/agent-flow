import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createGetActiveIssues } from '@agent-flow/daemon/active-issues'
import type { ActiveIssueDescriptor, ActiveIssueSource, ActiveIssuesReply } from '@agent-flow/daemon/active-issues'

type DiscoveryWorld = {
  root: string
  currentWorktree: string
  visibleWorktree: string
  visibleId: string
  source: ActiveIssueSource
  reply: ActiveIssuesReply
  requestId?: string
  sentinelPath?: string
  sentinelRepositoryUrl?: string
}

const currentWorkspaceId = 'w-current'
const currentProjectId = 'project-current'
const otherProjectId = 'project-other'
const visibleId = 'w-visible'
const requestId = 'r-42'
const now = () => new Date('2026-12-01T10:00:00.000Z')

const planOf = (status: 'in_progress' | 'done'): string =>
  JSON.stringify({
    issue: '#42',
    title: 'Active issue',
    steps: [
      {
        id: 's1',
        title: 'Implementation',
        role: 'dev-a',
        status,
        origin: 'planned',
        startedAt: '2026-12-01T09:00:00.000Z',
        endedAt: status === 'done' ? '2026-12-01T09:30:00.000Z' : null,
      },
    ],
  })

const writePlan = (worktree: string, status: 'in_progress' | 'done'): void => {
  writeFileSync(join(worktree, '.agent-flow', 'plan.json'), planOf(status))
}

const writePendingRequest = (worktree: string): void => {
  const request = {
    id: requestId,
    at: '2026-12-01T09:10:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table?',
    options: ['orders', 'invoices'],
    blocking: true,
  }
  writeFileSync(join(worktree, '.agent-flow', 'requests.jsonl'), `${JSON.stringify(request)}\n`)
}

const descriptorOf = (id: string, projectId: string, status: string, worktreeRoot: string): ActiveIssueDescriptor => ({
  id,
  projectId,
  status,
  project: { checkout: { worktreeRoot } },
})

Given(
  /^a visible worktree (in the current project|in another project) with (.+)$/,
  function (this: DiscoveryWorld, location: string, state: string): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'active-issue-discovery-')))
    this.currentWorktree = join(this.root, 'current')
    mkdirSync(join(this.currentWorktree, '.agent-flow'), { recursive: true })
    this.visibleWorktree = join(this.root, 'visible')
    mkdirSync(join(this.visibleWorktree, '.agent-flow'), { recursive: true })
    this.visibleId = visibleId
    if (!state.includes('no plan')) writePlan(this.visibleWorktree, state.includes('every plan step done') ? 'done' : 'in_progress')
    if (state.includes('pending request')) {
      this.requestId = requestId
      writePendingRequest(this.visibleWorktree)
    }
    if (state.includes('unreadable requests file')) {
      mkdirSync(join(this.visibleWorktree, '.agent-flow', 'requests.jsonl'))
    }
    const projectId = location === 'in the current project' ? currentProjectId : otherProjectId
    const status = state.includes('marked done by the host') ? 'done' : 'running'
    const current = descriptorOf(currentWorkspaceId, currentProjectId, 'running', this.currentWorktree)
    const visible = descriptorOf(visibleId, projectId, status, this.visibleWorktree)
    this.source = {
      ref: (workspaceId) => ({ refresh: async () => (workspaceId === currentWorkspaceId ? current : null) }),
      list: async () => ({ entries: [visible] }),
    }
  },
)

Given(
  "an active worktree's host descriptor carries a sentinel path and repository URL",
  function (this: DiscoveryWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'active-issue-discovery-')))
    this.currentWorktree = join(this.root, 'current')
    mkdirSync(join(this.currentWorktree, '.agent-flow'), { recursive: true })
    this.sentinelPath = join(this.root, 'sentinel-workspace-path-7f3a')
    this.visibleWorktree = join(this.root, 'visible')
    mkdirSync(join(this.visibleWorktree, '.agent-flow'), { recursive: true })
    writePlan(this.visibleWorktree, 'in_progress')
    this.visibleId = visibleId
    this.sentinelRepositoryUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const current = descriptorOf(currentWorkspaceId, currentProjectId, 'running', this.currentWorktree)
    const visible = {
      ...descriptorOf(visibleId, currentProjectId, 'running', this.visibleWorktree),
      project: {
        checkout: {
          worktreeRoot: this.visibleWorktree,
          cwd: this.sentinelPath,
          remoteUrl: this.sentinelRepositoryUrl,
        },
      },
      projectRootPath: this.sentinelPath,
      workspaceDirectory: this.sentinelPath,
      gitRuntime: { remoteUrl: this.sentinelRepositoryUrl },
    }
    this.source = {
      ref: (workspaceId) => ({ refresh: async () => (workspaceId === currentWorkspaceId ? current : null) }),
      list: async () => ({ entries: [visible] }),
    }
  },
)

Given(
  'the host refuses enumeration and the current workspace has a readable snapshot',
  function (this: DiscoveryWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'active-issue-discovery-')))
    this.currentWorktree = join(this.root, 'current')
    mkdirSync(join(this.currentWorktree, '.agent-flow'), { recursive: true })
    writePlan(this.currentWorktree, 'in_progress')
    const current = descriptorOf(currentWorkspaceId, currentProjectId, 'running', this.currentWorktree)
    this.source = {
      ref: (workspaceId) => ({ refresh: async () => (workspaceId === currentWorkspaceId ? current : null) }),
      list: async () => Promise.reject(new Error('permission denied')),
    }
  },
)

Given('twenty-one active worktrees in the current project', function (this: DiscoveryWorld): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'active-issue-discovery-')))
  this.currentWorktree = join(this.root, 'current')
  mkdirSync(join(this.currentWorktree, '.agent-flow'), { recursive: true })
  const entries: ActiveIssueDescriptor[] = []
  for (let index = 1; index <= 21; index += 1) {
    const worktree = join(this.root, `active-${index}`)
    mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
    writePlan(worktree, 'in_progress')
    entries.push(descriptorOf(`w-active-${index}`, currentProjectId, 'running', worktree))
  }
  const current = descriptorOf(currentWorkspaceId, currentProjectId, 'running', this.currentWorktree)
  this.source = {
    ref: (workspaceId) => ({ refresh: async () => (workspaceId === currentWorkspaceId ? current : null) }),
    list: async () => ({ entries }),
  }
})

When(
  'the operator asks for active issue snapshots from the current workspace',
  async function (this: DiscoveryWorld): Promise<void> {
    const getActiveIssues = createGetActiveIssues({ io: fs, now, home: join(this.root, 'home') })
    this.reply = await getActiveIssues({ workspaceId: currentWorkspaceId }, this.source)
  },
)

When(
  'the operator asks for active issue snapshots',
  async function (this: DiscoveryWorld): Promise<void> {
    const getActiveIssues = createGetActiveIssues({ io: fs, now, home: join(this.root, 'home') })
    this.reply = await getActiveIssues({ workspaceId: currentWorkspaceId }, this.source)
  },
)

const activeEntriesOf = (reply: ActiveIssuesReply) => {
  assert.equal(reply.kind, 'active-issues')
  return reply.entries
}

Then("the reply contains issue #42's current snapshot, including that request", function (this: DiscoveryWorld): void {
  const entry = activeEntriesOf(this.reply).find(({ workspaceId }) => workspaceId === this.visibleId)
  assert.ok(entry, 'the active worktree is missing from the reply')
  assert.equal(entry.snapshot.issue, '#42')
  assert.deepEqual(
    entry.snapshot.queue.map(({ id, type, text, blocking }) => ({ id, type, text, blocking })),
    [{ id: requestId, type: 'question', text: 'Which table?', blocking: true }],
  )
})

Then('the reply omits that worktree', function (this: DiscoveryWorld): void {
  assert.equal(activeEntriesOf(this.reply).some(({ workspaceId }) => workspaceId === this.visibleId), false)
})

Then("the reply contains issue #42's snapshot with its read error", function (this: DiscoveryWorld): void {
  const entry = activeEntriesOf(this.reply).find(({ workspaceId }) => workspaceId === this.visibleId)
  assert.ok(entry, 'the active worktree is missing from the reply')
  assert.equal(entry.snapshot.issue, '#42')
  assert.equal(entry.snapshot.requestsUnreadable, true)
  assert.deepEqual(
    entry.snapshot.errors.map(({ file, message }) => ({ file, message })),
    [{ file: 'requests.jsonl', message: 'cannot be read' }],
  )
})

Then('the reply contains its issue snapshot but neither sentinel', function (this: DiscoveryWorld): void {
  const entry = activeEntriesOf(this.reply).find(({ workspaceId }) => workspaceId === this.visibleId)
  assert.ok(entry, 'the active worktree is missing from the reply')
  assert.equal(entry.snapshot.issue, '#42')
  const serializedReply = JSON.stringify(this.reply)
  assert.equal(serializedReply.includes(this.sentinelPath ?? ''), false, 'the reply discloses the workspace path')
  assert.equal(
    serializedReply.includes(this.sentinelRepositoryUrl ?? ''),
    false,
    'the reply discloses the repository URL',
  )
})

Then(
  'the reply contains twenty snapshots and reports one active issue omitted',
  function (this: DiscoveryWorld): void {
    assert.equal(this.reply.kind, 'active-issues')
    if (this.reply.kind !== 'active-issues') return
    assert.equal(this.reply.entries.length, 20)
    assert.equal(this.reply.omittedActiveIssues, 1)
  },
)

Then('the reply contains only that snapshot labelled "Current workspace only"', function (this: DiscoveryWorld): void {
  assert.equal(this.reply.kind, 'active-issues')
  if (this.reply.kind !== 'active-issues') return
  assert.equal(this.reply.scope, 'current-workspace-only')
  const entries = this.reply.entries
  assert.equal(entries.length, 1)
  const entry = entries[0]
  assert.ok(entry, 'the current workspace snapshot is missing from the reply')
  assert.equal(entry.workspaceId, currentWorkspaceId)
  assert.equal(entry.snapshot.issue, '#42')
  assert.equal((entry as { readonly label?: string }).label, 'Current workspace only')
})

After(function (this: DiscoveryWorld): void {
  if (this.root !== undefined) rmSync(this.root, { recursive: true, force: true })
})
