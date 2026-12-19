import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ReadIo } from '@agent-flow/daemon/snapshot'
import { createGetActiveIssues } from './get-active-issues'
import { createGetActiveIssues as createIndexGetActiveIssues } from './index'
import { createLocalWorktreeSource } from './source'
import type { LocalWorktreeSource } from './source'
import type { LocalWorktreeDescriptor } from './worktrees'

const now = new Date('2026-12-01T10:00:00.000Z')
const currentProjectId = 'project-current'
const otherProjectId = 'project-other'

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'local-active-issues-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const worktreeOf = (name: string, plan?: unknown, setup?: (agentFlow: string) => void): string => {
  const worktree = join(root, name)
  const agentFlow = join(worktree, '.agent-flow')
  mkdirSync(agentFlow, { recursive: true })
  if (plan !== undefined) writeFileSync(join(agentFlow, 'plan.json'), JSON.stringify(plan))
  setup?.(agentFlow)
  return worktree
}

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

const requestLineOf = (blocking: boolean, id = 'r-42'): string =>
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

const requestLine = requestLineOf(true)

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

const writeLoopingFacts = (worktree: string): void => {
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

const getActiveIssues = (source: LocalWorktreeSource) =>
  createGetActiveIssues({ io: fs, now: () => now, home: join(root, 'home') })(source)

const sourceOf = (
  current: LocalWorktreeDescriptor | null | undefined,
  entries: readonly LocalWorktreeDescriptor[] = [],
): LocalWorktreeSource => ({
  current: async () => current,
  list: async () => ({ entries }),
})

const sentinelPath = (): string => join(root, 'sentinel-path-7f3a')
const sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'

const activeDescriptorOf = (
  id: string,
  projectId: string,
  status: string,
  worktreeRoot: string,
): LocalWorktreeDescriptor => descriptorOf(id, projectId, status, worktreeRoot, sentinelPath(), sentinelUrl)

describe('standalone active issues discovery', () => {
  it('standalone_discovery_lists_current_project_active_issues_without_sentinels', async () => {
    const current = worktreeOf('current')
    const first = worktreeOf('first', planOf('#41', 'Add login', 'in_progress'))
    const second = worktreeOf('second', planOf('#42', 'Fix payment', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLine}\n`)
    })
    const other = worktreeOf('other', planOf('#43', 'Other project issue', 'in_progress'))
    const completed = worktreeOf('completed', planOf('#44', 'Finished issue', 'done'))
    const sentinelPath = join(root, 'sentinel-path-7f3a')
    const sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const source = createLocalWorktreeSource(descriptorOf('w-current', currentProjectId, 'running', current, sentinelPath, sentinelUrl), [
      descriptorOf('w-first', currentProjectId, 'running', first, sentinelPath, sentinelUrl),
      descriptorOf('w-second', currentProjectId, 'needs_input', second, sentinelPath, sentinelUrl),
      descriptorOf('w-other', otherProjectId, 'running', other, sentinelPath, sentinelUrl),
      descriptorOf('w-completed', currentProjectId, 'running', completed, sentinelPath, sentinelUrl),
    ])

    const reply = await getActiveIssues(source)

    expect(reply).toEqual({
      kind: 'active-issues',
      omittedActiveIssues: 0,
      entries: [
        { workspaceId: 'w-first', title: 'Add login', attention: 'progressing' },
        { workspaceId: 'w-second', title: 'Fix payment', attention: 'waiting_on_you' },
      ],
    })
    const serialized = JSON.stringify(reply)
    expect(serialized).not.toContain(sentinelPath)
    expect(serialized).not.toContain(sentinelUrl)
    expect(serialized).not.toContain('Other project issue')
    expect(serialized).not.toContain('Finished issue')
  })

  it('standalone_multi_issue_attention_unknown_before_waiting_looping_progressing', async () => {
    const current = worktreeOf('current-attention')
    const progressing = worktreeOf('progressing', planOf('#51', 'Progressing issue', 'in_progress'))
    const waiting = worktreeOf('waiting', planOf('#52', 'Waiting issue', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLine}\n`)
    })
    writeLoopingFacts(waiting)
    const looping = worktreeOf('looping', planOf('#53', 'Looping issue', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLineOf(false)}\n`)
    })
    writeLoopingFacts(looping)
    const unknown = worktreeOf('unknown', planOf('#54', 'Unknown issue', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLine}\n`)
      writeFileSync(join(agentFlow, 'decisions.jsonl'), '{')
    })
    writeLoopingFacts(unknown)
    const source = sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current), [
      activeDescriptorOf('w-progressing', currentProjectId, 'running', progressing),
      activeDescriptorOf('w-waiting', currentProjectId, 'running', waiting),
      activeDescriptorOf('w-looping', currentProjectId, 'running', looping),
      activeDescriptorOf('w-unknown', currentProjectId, 'failed', unknown),
    ])

    const reply = await getActiveIssues(source)

    expect(reply).toEqual({
      kind: 'active-issues',
      omittedActiveIssues: 0,
      entries: [
        { workspaceId: 'w-progressing', title: 'Progressing issue', attention: 'progressing' },
        { workspaceId: 'w-waiting', title: 'Waiting issue', attention: 'waiting_on_you' },
        { workspaceId: 'w-looping', title: 'Looping issue', attention: 'looping' },
        { workspaceId: 'w-unknown', title: 'Unknown issue', attention: 'unknown' },
      ],
    })
  })

  it('standalone_attention_refreshes_without_reopening_on_readable_run_data', async () => {
    const current = worktreeOf('current-refresh')
    const active = worktreeOf('refresh', planOf('#55', 'Refresh issue', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), '{')
    })
    const source = sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current), [
      activeDescriptorOf('w-refresh', currentProjectId, 'running', active),
    ])
    const getActiveIssues = createGetActiveIssues({ io: fs, now: () => now, home: join(root, 'home') })

    const initialReply = await getActiveIssues(source)

    expect(initialReply).toEqual({
      kind: 'active-issues',
      omittedActiveIssues: 0,
      entries: [{ workspaceId: 'w-refresh', title: 'Refresh issue', attention: 'unknown' }],
    })

    writeFileSync(join(active, '.agent-flow', 'requests.jsonl'), `${requestLine}\n`)
    const refreshedReply = await getActiveIssues(source)

    expect(refreshedReply).toEqual({
      kind: 'active-issues',
      omittedActiveIssues: 0,
      entries: [{ workspaceId: 'w-refresh', title: 'Refresh issue', attention: 'waiting_on_you' }],
    })
  })

  it('standalone_discovery_caps_at_twenty_and_counts_omitted_issues', async () => {
    const current = worktreeOf('current-cap')
    const active = Array.from({ length: 21 }, (_, index) => {
      const worktree = worktreeOf(
        `active-${index + 1}`,
        planOf(`#${index + 1}`, `Active issue ${index + 1}`, 'in_progress'),
      )
      return activeDescriptorOf(`w-active-${index + 1}`, currentProjectId, 'running', worktree)
    })

    const reply = await getActiveIssues(
      sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current), active),
    )

    expect(reply.kind).toBe('active-issues')
    if (reply.kind !== 'active-issues') return
    expect(reply.entries.map(({ workspaceId }) => workspaceId)).toEqual(
      Array.from({ length: 20 }, (_, index) => `w-active-${index + 1}`),
    )
    expect(reply).toHaveProperty('omittedActiveIssues', 1)
  })

  it.each([
    ['missing', null],
    ['undefined', undefined],
  ])('refuses when the current workspace is %s', async (_label, current) => {
    expect(await getActiveIssues(sourceOf(current))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('refuses when reading the current workspace fails', async () => {
    const source: LocalWorktreeSource = {
      current: async () => Promise.reject(new Error('host down')),
      list: async () => ({ entries: [] }),
    }

    expect(await getActiveIssues(source)).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('refuses a current descriptor whose worktree root cannot be used', async () => {
    const current = { ...activeDescriptorOf('w-current', currentProjectId, 'running', root), worktreeRoot: 'relative' }

    expect(await getActiveIssues(sourceOf(current))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('refuses a current workspace whose project id is missing', async () => {
    const current = join(root, 'current')
    mkdirSync(current)
    const descriptor = activeDescriptorOf('w-current', '', 'running', current)

    expect(await getActiveIssues(sourceOf(descriptor))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('refuses a current workspace whose worktree root does not exist', async () => {
    const descriptor = activeDescriptorOf('w-current', currentProjectId, 'running', join(root, 'missing'))

    expect(await getActiveIssues(sourceOf(descriptor))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('returns no active issue when listing the project worktrees fails', async () => {
    const current = join(root, 'current')
    mkdirSync(current)
    const source: LocalWorktreeSource = {
      current: async () => activeDescriptorOf('w-current', currentProjectId, 'running', current),
      list: async () => Promise.reject(new Error('enumeration denied')),
    }

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [], omittedActiveIssues: 0 })
  })

  it('denied_standalone_enumeration_falls_back_to_current_workspace_only', async () => {
    const current = worktreeOf('current-fallback', planOf('#46', 'Current workspace issue', 'in_progress'))
    const source: LocalWorktreeSource = {
      current: async () => activeDescriptorOf('w-current', currentProjectId, 'running', current),
      list: async () => Promise.reject(new Error('enumeration denied')),
    }

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      entries: [
        {
          workspaceId: 'w-current',
          title: 'Current workspace issue',
          attention: 'progressing',
          label: 'Current workspace only',
        },
      ],
      omittedActiveIssues: 0,
    })
  })

  it('omits listed descriptors without a usable root or an existing worktree', async () => {
    const current = worktreeOf('current')
    const relative = { ...activeDescriptorOf('w-relative', currentProjectId, 'running', current), worktreeRoot: 'relative' }
    const unrooted = { ...activeDescriptorOf('w-unrooted', currentProjectId, 'running', current), worktreeRoot: null }
    const missing = activeDescriptorOf('w-missing', currentProjectId, 'running', join(root, 'missing'))
    const source = sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current), [
      relative,
      unrooted,
      missing,
    ])

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [], omittedActiveIssues: 0 })
  })

  it('exposes the standalone active issues entry point', async () => {
    const current = worktreeOf('current-index')
    const source = sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current))

    const reply = await createIndexGetActiveIssues({ io: fs, now: () => now, home: join(root, 'home') })(source)

    expect(reply).toEqual({ kind: 'active-issues', entries: [], omittedActiveIssues: 0 })
  })

  it('keeps an active worktree that follows unusable or inactive descriptors', async () => {
    const current = worktreeOf('current')
    const active = worktreeOf('active', planOf('#45', 'Kept issue', 'in_progress'))
    const relative = { ...activeDescriptorOf('w-relative', currentProjectId, 'running', active), worktreeRoot: 'relative' }
    const source = sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current), [
      relative,
      activeDescriptorOf('w-other', otherProjectId, 'running', active),
      activeDescriptorOf('w-done', currentProjectId, 'done', active),
      activeDescriptorOf('w-missing', currentProjectId, 'running', join(root, 'missing')),
      activeDescriptorOf('w-active', currentProjectId, 'running', active),
    ])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      omittedActiveIssues: 0,
      entries: [{ workspaceId: 'w-active', title: 'Kept issue', attention: 'progressing' }],
    })
  })

  it('reads neither the path nor the plan of another-project and host-done worktrees', async () => {
    const current = worktreeOf('current')
    const other = worktreeOf('other', planOf('#43', 'Other project issue', 'in_progress'))
    const done = worktreeOf('done', planOf('#44', 'Host done issue', 'in_progress'))
    const resolved: string[] = []
    const opened: string[] = []
    const spyIo: ReadIo = {
      ...fs,
      realpathSync: ((path: fs.PathLike) => {
        resolved.push(String(path))
        return fs.realpathSync(path)
      }) as ReadIo['realpathSync'],
      openSync: ((path: fs.PathLike, flag: number) => {
        opened.push(String(path))
        return fs.openSync(path, flag)
      }) as ReadIo['openSync'],
    }
    const listed = [
      activeDescriptorOf('w-other', otherProjectId, 'running', other),
      activeDescriptorOf('w-done', currentProjectId, 'done', done),
    ]

    await createGetActiveIssues({ io: spyIo, now: () => now, home: join(root, 'home') })(
      sourceOf(activeDescriptorOf('w-current', currentProjectId, 'running', current), listed),
    )

    expect(resolved.filter((path) => path === other || path === done)).toEqual([])
    expect(
      opened.filter((path) => path.startsWith(join(other, '.agent-flow')) || path.startsWith(join(done, '.agent-flow'))),
    ).toEqual([])
  })
})
