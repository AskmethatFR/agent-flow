import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createGetActiveIssues } from '@agent-flow/daemon/active-issues'
import type { ActiveIssueDescriptor, ActiveIssueSource, ActiveIssuesReply } from '@agent-flow/daemon/active-issues'

type AttentionWorld = {
  root: string
  visibleWorktree: string
  source: ActiveIssueSource
  reply: ActiveIssuesReply
}

const currentWorkspaceId = 'w-current'
const currentProjectId = 'project-current'
const visibleId = 'w-visible'
const requestId = 'r-42'
const now = () => new Date('2026-12-01T10:00:00.000Z')

const planOf = (): string =>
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

const requestLine = (blocking: boolean, id = requestId): string =>
  JSON.stringify({
    id,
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

const hostRecordPathOf = (home: string, worktree: string): string =>
  join(
    home,
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(realpathSync(worktree)).digest('hex'),
    'verified-facts.jsonl',
  )

const writeLoopingFacts = (worktree: string, home: string): void => {
  const text = ['2026-12-01T09:10:00.000Z', '2026-12-01T09:20:00.000Z', '2026-12-01T09:30:00.000Z']
    .map((at) => `${failingLine(at)}\n`)
    .join('')
  writeFileSync(join(worktree, '.agent-flow', 'verified-facts.jsonl'), text)
  const record = hostRecordPathOf(home, worktree)
  mkdirSync(join(record, '..'), { recursive: true })
  writeFileSync(record, text)
}

const descriptorOf = (id: string, status: string, worktreeRoot: string): ActiveIssueDescriptor => ({
  id,
  projectId: currentProjectId,
  status,
  project: { checkout: { worktreeRoot } },
})

const writeLoopingFactsIf = (worktree: string, home: string, signals: string): void => {
  if (signals.includes('a looping step') && !signals.includes('no looping step')) {
    writeLoopingFacts(worktree, home)
  }
}

const hostStatusOf = (signals: string): string => {
  if (signals.includes('host status failed')) return 'failed'
  if (signals.includes('host status needs_input')) return 'needs_input'
  if (signals.includes('host status attention')) return 'attention'
  return 'running'
}

Given(/^(?:a readable active issue|an active issue) with (.+)$/, function (this: AttentionWorld, signals: string): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'issue-attention-')))
  const currentWorktree = join(this.root, 'current')
  mkdirSync(join(currentWorktree, '.agent-flow'), { recursive: true })
  this.visibleWorktree = join(this.root, 'visible')
  mkdirSync(join(this.visibleWorktree, '.agent-flow'), { recursive: true })
  writeFileSync(join(this.visibleWorktree, '.agent-flow', 'plan.json'), planOf())
  if (signals.includes('a visible pending blocking request') || signals.includes('host status failed with blocking input')) {
    writeFileSync(join(this.visibleWorktree, '.agent-flow', 'requests.jsonl'), `${requestLine(true)}\n`)
  }
  if (signals.includes('only non-blocking requests')) {
    writeFileSync(join(this.visibleWorktree, '.agent-flow', 'requests.jsonl'), `${requestLine(false)}\n`)
  }
  if (signals.includes('a snapshot error')) {
    writeFileSync(join(this.visibleWorktree, '.agent-flow', 'decisions.jsonl'), '{')
  }
  if (signals.includes('unreadable requests')) {
    mkdirSync(join(this.visibleWorktree, '.agent-flow', 'requests.jsonl'))
  }
  if (signals.includes('omitted pending requests')) {
    const lines = Array.from({ length: 51 }, (_, index) => requestLine(false, `r-${index + 1}`))
    writeFileSync(join(this.visibleWorktree, '.agent-flow', 'requests.jsonl'), `${lines.join('\n')}\n`)
  }
  writeLoopingFactsIf(this.visibleWorktree, join(this.root, 'home'), signals)
  const current = descriptorOf(currentWorkspaceId, 'running', currentWorktree)
  const visible = descriptorOf(visibleId, hostStatusOf(signals), this.visibleWorktree)
  this.source = {
    ref: (workspaceId) => ({ refresh: async () => (workspaceId === currentWorkspaceId ? current : null) }),
    list: async () => ({ entries: [visible] }),
  }
})

When('the operator asks for active issue attention', async function (this: AttentionWorld): Promise<void> {
  const getActiveIssues = createGetActiveIssues({ io: fs, now, home: join(this.root, 'home') })
  this.reply = await getActiveIssues({ workspaceId: currentWorkspaceId }, this.source)
})

Then(/^the issue's attention is (.+)$/, function (this: AttentionWorld, state: string): void {
  assert.equal(this.reply.kind, 'active-issues')
  if (this.reply.kind !== 'active-issues') return
  const entry = this.reply.entries.find(({ workspaceId }) => workspaceId === visibleId)
  assert.ok(entry, 'the active issue is missing from the reply')
  const unquoted = state.replace(/^"|"$/g, '')
  const expected = unquoted === 'waiting on you' ? 'waiting_on_you' : unquoted
  assert.equal(entry.attention, expected)
})

After(function (this: AttentionWorld): void {
  if (this.root !== undefined) rmSync(this.root, { recursive: true, force: true })
})
