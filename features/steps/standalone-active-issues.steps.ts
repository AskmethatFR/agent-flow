import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import {
  createGetActiveIssues,
  createLocalWorktreeSource,
} from '@agent-flow/local/active-issues'
import type { LocalActiveIssuesReply, LocalWorktreeDescriptor } from '@agent-flow/local/active-issues'

type StandaloneWorld = {
  root: string
  source: ReturnType<typeof createLocalWorktreeSource>
  reply: LocalActiveIssuesReply
  refreshActiveIssues: () => Promise<LocalActiveIssuesReply>
  refreshRequestsPath: string
  sentinelPath: string
  sentinelUrl: string
}

const currentProjectId = 'project-current'
const otherProjectId = 'project-other'
const now = () => new Date('2026-12-01T10:00:00.000Z')
const activeTitles = ['Standalone platform issue', 'Standalone billing issue'] as const

const planOf = (issue: string, title: string, status: 'in_progress' | 'done'): unknown => ({
  issue,
  title,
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

const attentionTitles = ['Standalone progressing issue', 'Standalone waiting issue', 'Standalone looping issue', 'Standalone unknown issue'] as const
const refreshTitle = 'Standalone refresh issue'

const requestLineOf = (blocking: boolean): string =>
  JSON.stringify({
    id: 'r-42',
    at: '2026-12-01T09:10:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table?',
    options: ['orders', 'invoices'],
    blocking,
  })

const failingLine = (at: string): string =>
  JSON.stringify({
    at,
    tool: 'vitest',
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    passed: 0,
    total: 1,
    failedSuites: 0,
    failures: [{ test: 'core/src/example.test.ts > loops', fingerprint: '0'.repeat(32) }],
  })

const writeLoopingFacts = (root: string, worktree: string): void => {
  const text = ['2026-12-01T09:10:00.000Z', '2026-12-01T09:20:00.000Z', '2026-12-01T09:30:00.000Z']
    .map((at) => `${failingLine(at)}\n`)
    .join('')
  writeFileSync(join(worktree, '.agent-flow', 'verified-facts.jsonl'), text)
  const record = join(
    root,
    'home/.local/state/agent-flow/worktrees',
    createHash('sha256').update(realpathSync(worktree)).digest('hex'),
    'verified-facts.jsonl',
  )
  mkdirSync(join(record, '..'), { recursive: true })
  writeFileSync(record, text)
}

const descriptorOf = (
  id: string,
  projectId: string,
  status: string,
  worktreeRoot: string,
  sentinelPath: string,
  sentinelUrl: string,
): LocalWorktreeDescriptor => ({
  id,
  projectId,
  status,
  worktreeRoot,
  path: sentinelPath,
  repositoryUrl: sentinelUrl,
})

const worktreeOf = (root: string, name: string, plan?: unknown): string => {
  const worktree = join(root, name)
  const agentFlow = join(worktree, '.agent-flow')
  mkdirSync(agentFlow, { recursive: true })
  if (plan !== undefined) writeFileSync(join(agentFlow, 'plan.json'), JSON.stringify(plan))
  return worktree
}

Given(
  'outside Paseo, the current project has two active issues with sentinel path and repository URL descriptors, plus another-project and completed issues',
  function (this: StandaloneWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-active-issues-')))
    this.sentinelPath = join(this.root, 'sentinel-workspace-path-7f3a')
    this.sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const current = worktreeOf(this.root, 'current')
    const first = worktreeOf(this.root, 'first', planOf('#41', activeTitles[0], 'in_progress'))
    const second = worktreeOf(this.root, 'second', planOf('#42', activeTitles[1], 'in_progress'))
    const other = worktreeOf(this.root, 'other', planOf('#43', 'Other project issue', 'in_progress'))
    const completed = worktreeOf(this.root, 'completed', planOf('#44', 'Completed issue', 'done'))
    this.source = createLocalWorktreeSource(
      descriptorOf('w-current', currentProjectId, 'running', current, this.sentinelPath, this.sentinelUrl),
      [
        descriptorOf('w-first', currentProjectId, 'running', first, this.sentinelPath, this.sentinelUrl),
        descriptorOf('w-second', currentProjectId, 'needs_input', second, this.sentinelPath, this.sentinelUrl),
        descriptorOf('w-other', otherProjectId, 'running', other, this.sentinelPath, this.sentinelUrl),
        descriptorOf('w-completed', currentProjectId, 'running', completed, this.sentinelPath, this.sentinelUrl),
      ],
    )
  },
)

Given('twenty-one active issues in the current project', function (this: StandaloneWorld): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-active-issues-')))
  this.sentinelPath = join(this.root, 'sentinel-workspace-path-7f3a')
  this.sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
  const current = worktreeOf(this.root, 'current')
  const entries = Array.from({ length: 21 }, (_, index) => {
    const worktree = worktreeOf(
      this.root,
      `active-${index + 1}`,
      planOf(`#${index + 1}`, `Standalone active issue ${index + 1}`, 'in_progress'),
    )
    return descriptorOf(
      `w-active-${index + 1}`,
      currentProjectId,
      'running',
      worktree,
      this.sentinelPath,
      this.sentinelUrl,
    )
  })
  this.source = createLocalWorktreeSource(
    descriptorOf('w-current', currentProjectId, 'running', current, this.sentinelPath, this.sentinelUrl),
    entries,
  )
})

Given(
  'the standalone host denies project enumeration and the current workspace has a readable active issue',
  function (this: StandaloneWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-active-issues-')))
    this.sentinelPath = join(this.root, 'sentinel-workspace-path-7f3a')
    this.sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const current = worktreeOf(this.root, 'current', planOf('#46', 'Current workspace issue', 'in_progress'))
    const descriptor = descriptorOf(
      'w-current',
      currentProjectId,
      'running',
      current,
      this.sentinelPath,
      this.sentinelUrl,
    )
    this.source = {
      current: async () => descriptor,
      list: async () => Promise.reject(new Error('enumeration denied')),
    }
  },
)

Given(
  'four active issues outside Paseo: one progressing, one waiting on you with a looping step, one looping without blocking input, and one with failed host status, snapshot error, unreadable requests and omitted requests plus blocking input and a looping step',
  function (this: StandaloneWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-active-issues-')))
    this.sentinelPath = join(this.root, 'sentinel-workspace-path-7f3a')
    this.sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const current = worktreeOf(this.root, 'current-attention')
    const progressing = worktreeOf(this.root, 'progressing', planOf('#51', attentionTitles[0], 'in_progress'))
    const waiting = worktreeOf(this.root, 'waiting', planOf('#52', attentionTitles[1], 'in_progress'))
    writeFileSync(join(waiting, '.agent-flow', 'requests.jsonl'), `${requestLineOf(true)}\n`)
    writeLoopingFacts(this.root, waiting)
    const looping = worktreeOf(this.root, 'looping', planOf('#53', attentionTitles[2], 'in_progress'))
    writeFileSync(join(looping, '.agent-flow', 'requests.jsonl'), `${requestLineOf(false)}\n`)
    writeLoopingFacts(this.root, looping)
    const unknown = worktreeOf(this.root, 'unknown', planOf('#54', attentionTitles[3], 'in_progress'))
    writeFileSync(join(unknown, '.agent-flow', 'requests.jsonl'), `${requestLineOf(true)}\n`)
    writeFileSync(join(unknown, '.agent-flow', 'decisions.jsonl'), '{')
    writeLoopingFacts(this.root, unknown)
    this.source = createLocalWorktreeSource(
      descriptorOf('w-current', currentProjectId, 'running', current, this.sentinelPath, this.sentinelUrl),
      [
        descriptorOf('w-progressing', currentProjectId, 'running', progressing, this.sentinelPath, this.sentinelUrl),
        descriptorOf('w-waiting', currentProjectId, 'running', waiting, this.sentinelPath, this.sentinelUrl),
        descriptorOf('w-looping', currentProjectId, 'running', looping, this.sentinelPath, this.sentinelUrl),
        descriptorOf('w-unknown', currentProjectId, 'failed', unknown, this.sentinelPath, this.sentinelUrl),
      ],
    )
  },
)

Given('standalone Agent Flow lists an active issue as "Unknown"', async function (this: StandaloneWorld): Promise<void> {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-active-issues-')))
  this.sentinelPath = join(this.root, 'sentinel-workspace-path-7f3a')
  this.sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
  const current = worktreeOf(this.root, 'current-refresh')
  const active = worktreeOf(this.root, 'refresh', planOf('#55', refreshTitle, 'in_progress'))
  this.refreshRequestsPath = join(active, '.agent-flow', 'requests.jsonl')
  writeFileSync(this.refreshRequestsPath, '{')
  this.source = createLocalWorktreeSource(
    descriptorOf('w-current', currentProjectId, 'running', current, this.sentinelPath, this.sentinelUrl),
    [descriptorOf('w-refresh', currentProjectId, 'running', active, this.sentinelPath, this.sentinelUrl)],
  )
  const getActiveIssues = createGetActiveIssues({ io: fs, now, home: join(this.root, 'home') })
  this.refreshActiveIssues = () => getActiveIssues(this.source)

  this.reply = await this.refreshActiveIssues()

  assert.equal(this.reply.kind, 'active-issues')
  if (this.reply.kind !== 'active-issues') return
  assert.deepEqual(this.reply.entries, [
    { workspaceId: 'w-refresh', title: refreshTitle, attention: 'unknown' },
  ])
})

When('the operator opens standalone Agent Flow', async function (this: StandaloneWorld): Promise<void> {
  const getActiveIssues = createGetActiveIssues({ io: fs, now, home: join(this.root, 'home') })
  this.reply = await getActiveIssues(this.source)
})

When('its run data becomes readable with a pending blocking request', async function (this: StandaloneWorld): Promise<void> {
  writeFileSync(this.refreshRequestsPath, `${requestLineOf(true)}\n`)
  this.reply = await this.refreshActiveIssues()
})

Then(
  'only the two active issue titles and their attention states are listed, with neither sentinel',
  function (this: StandaloneWorld): void {
    assert.equal(this.reply.kind, 'active-issues')
    if (this.reply.kind !== 'active-issues') return
    assert.deepEqual(
      this.reply.entries.map(({ title }) => title),
      [...activeTitles],
    )
    assert.deepEqual(
      this.reply.entries.map(({ attention }) => attention),
      ['progressing', 'waiting_on_you'],
    )
    const serialized = JSON.stringify(this.reply)
    assert.equal(serialized.includes(this.sentinelPath), false, 'the reply discloses the workspace path')
    assert.equal(serialized.includes(this.sentinelUrl), false, 'the reply discloses the repository URL')
    assert.equal(serialized.includes('Other project issue'), false, 'the reply lists another project issue')
    assert.equal(serialized.includes('Completed issue'), false, 'the reply lists a completed issue')
  },
)

Then(
  'twenty issues are listed and "Active issues not shown: 1" appears',
  function (this: StandaloneWorld): void {
    assert.equal(this.reply.kind, 'active-issues')
    if (this.reply.kind !== 'active-issues') return
    assert.equal(this.reply.entries.length, 20)
    assert.equal(Reflect.get(this.reply, 'omittedActiveIssues'), 1)
  },
)

Then('only that issue is listed with "Current workspace only"', function (this: StandaloneWorld): void {
  assert.equal(this.reply.kind, 'active-issues')
  if (this.reply.kind !== 'active-issues') return
  assert.deepEqual(this.reply.entries, [
    {
      workspaceId: 'w-current',
      title: 'Current workspace issue',
      attention: 'progressing',
      label: 'Current workspace only',
    },
  ])
  assert.equal(this.reply.omittedActiveIssues, 0)
})

Then(
  'all four stay listed as "Progressing", "Waiting on you", "Looping" and "Unknown" respectively',
  function (this: StandaloneWorld): void {
    assert.equal(this.reply.kind, 'active-issues')
    if (this.reply.kind !== 'active-issues') return
    assert.deepEqual(
      this.reply.entries.map(({ title, attention }) => ({ title, attention })),
      [
        { title: attentionTitles[0], attention: 'progressing' },
        { title: attentionTitles[1], attention: 'waiting_on_you' },
        { title: attentionTitles[2], attention: 'looping' },
        { title: attentionTitles[3], attention: 'unknown' },
      ],
    )
  },
)

Then('without reopening, that issue remains listed as "Waiting on you"', function (this: StandaloneWorld): void {
  assert.equal(this.reply.kind, 'active-issues')
  if (this.reply.kind !== 'active-issues') return
  assert.deepEqual(this.reply.entries, [
    { workspaceId: 'w-refresh', title: refreshTitle, attention: 'waiting_on_you' },
  ])
})

After(function (this: StandaloneWorld): void {
  if (this.root !== undefined) rmSync(this.root, { recursive: true, force: true })
})
