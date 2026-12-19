import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { createGetActiveIssues } from './get-active-issues'
import type { ActiveIssueDescriptor, ActiveIssueSource } from './get-active-issues'
import { workspaceDescriptorOf } from './workspace-descriptor'

const now = new Date('2026-12-01T10:00:00.000Z')
const currentWorkspaceId = 'w-current'
const currentProjectId = 'project-current'
const otherProjectId = 'project-other'

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'get-active-issues-')))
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

const planOf = (issue: string, status: 'todo' | 'in_progress' | 'done'): unknown => ({
  issue,
  title: `Plan ${issue}`,
  steps: [
    {
      id: 's1',
      title: 'Implementation',
      role: 'dev-a',
      status,
      origin: 'planned',
      startedAt: status === 'todo' ? null : '2026-12-01T09:00:00.000Z',
      endedAt: status === 'done' ? '2026-12-01T09:30:00.000Z' : null,
    },
  ],
})

const descriptorOf = (
  id: string,
  projectId: string,
  status: string,
  worktreeRoot: string,
): ActiveIssueDescriptor => ({
  id,
  projectId,
  status,
  project: { checkout: { worktreeRoot } },
})

const sourceOf = (
  current: ActiveIssueDescriptor | null,
  entries: readonly ActiveIssueDescriptor[] = [],
): ActiveIssueSource => ({
  ref: () => ({ refresh: async () => current }),
  list: async () => ({ entries }),
})

const requestLine = JSON.stringify({
  id: 'r-42',
  at: '2026-12-01T09:10:00.000Z',
  step: 's1',
  role: 'dev-a',
  type: 'question',
  text: 'Which table?',
  options: ['orders', 'invoices'],
  blocking: true,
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

const getActiveIssues = (source: ActiveIssueSource, request: unknown = { workspaceId: currentWorkspaceId }) =>
  createGetActiveIssues({ io: fs, now: () => now, home: join(root, 'home') })(request, source)

const currentDescriptor = (worktree: string, projectId = currentProjectId): ActiveIssueDescriptor =>
  descriptorOf(currentWorkspaceId, projectId, 'running', worktree)

describe('getActiveIssues', () => {
  it('active_worktree_snapshot_with_pending_request', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLine}\n`)
    })
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    const reply = await getActiveIssues(source)

    expect(reply).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [
        {
          workspaceId: 'w-42',
          attention: 'waiting_on_you',
          snapshot: expect.objectContaining({
            issue: '#42',
            title: 'Plan #42',
            currentAgent: null,
            ci: null,
            queue: [
              expect.objectContaining({
                id: 'r-42',
                step: 's1',
                role: 'dev-a',
                type: 'question',
                text: 'Which table?',
                blocking: true,
              }),
            ],
            errors: [],
          }),
        },
      ],
    })
  })

  it('another_project_worktree_omitted', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'))
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-other', otherProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [],
      omittedActiveIssues: 0,
    })
  })

  it('worktree_without_plan_omitted', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible')
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [],
      omittedActiveIssues: 0,
    })
  })

  it('all_steps_done_omitted', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'done'))
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [],
      omittedActiveIssues: 0,
    })
  })

  it('unreadable_requests_keeps_snapshot_error', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'), (agentFlow) => {
      mkdirSync(join(agentFlow, 'requests.jsonl'))
    })
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [
        {
          workspaceId: 'w-42',
          attention: 'unknown',
          snapshot: expect.objectContaining({
            issue: '#42',
            requestsUnreadable: true,
            queue: [],
            errors: [{ file: 'requests.jsonl', location: null, field: null, message: 'cannot be read' }],
          }),
        },
      ],
    })
  })

  it('host_done_worktree_omitted', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'))
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'done', visible)])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [],
      omittedActiveIssues: 0,
    })
  })

  it('asks the host for the worktrees of the current project', async () => {
    const current = worktreeOf('current')
    const asked: unknown[] = []
    const source: ActiveIssueSource = {
      ref: () => ({ refresh: async () => currentDescriptor(current) }),
      list: async (options) => {
        asked.push(options)
        return { entries: [] }
      },
    }

    await getActiveIssues(source)

    expect(asked).toEqual([{ filter: { projectId: currentProjectId } }])
  })

  it('refused_enumeration_empty_fallback_scope_current_workspace_only', async () => {
    const current = worktreeOf('current')
    const source: ActiveIssueSource = {
      ref: () => ({ refresh: async () => currentDescriptor(current) }),
      list: async () => Promise.reject(new Error('permission denied')),
    }

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-workspace-only',
      entries: [],
      omittedActiveIssues: 0,
    })
  })

  it('refused_enumeration_current_workspace_fallback', async () => {
    const current = worktreeOf('current', planOf('#42', 'in_progress'))
    const source: ActiveIssueSource = {
      ref: () => ({ refresh: async () => currentDescriptor(current) }),
      list: async () => Promise.reject(new Error('permission denied')),
    }

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      scope: 'current-workspace-only',
      omittedActiveIssues: 0,
      entries: [
        {
          workspaceId: currentWorkspaceId,
          attention: 'progressing',
          label: 'Current workspace only',
          snapshot: expect.objectContaining({ issue: '#42', title: 'Plan #42' }),
        },
      ],
    })
  })

  it('refuses an invalid request without reading a worktree', async () => {
    const current = worktreeOf('current')

    expect(await getActiveIssues(sourceOf(currentDescriptor(current)), { workspaceId: '' })).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses a workspace the host does not know', async () => {
    expect(await getActiveIssues(sourceOf(null))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('refuses a current workspace the host fails to read', async () => {
    const source: ActiveIssueSource = {
      ref: () => ({ refresh: async () => Promise.reject(new Error('host down')) }),
      list: async () => ({ entries: [] }),
    }

    expect(await getActiveIssues(source)).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('refuses a current workspace whose project id is missing', async () => {
    const current = worktreeOf('current')

    expect(await getActiveIssues(sourceOf(currentDescriptor(current, '')))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses a current workspace whose worktree root does not exist', async () => {
    const current = descriptorOf(currentWorkspaceId, currentProjectId, 'running', join(root, 'missing'))

    expect(await getActiveIssues(sourceOf(current))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('omits a visible worktree without a worktree root', async () => {
    const current = worktreeOf('current')
    const malformed = { ...descriptorOf('w-bad', currentProjectId, 'running', current), project: { checkout: {} } }

    expect(await getActiveIssues(sourceOf(currentDescriptor(current), [malformed]))).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [],
    })
  })

  it('omits a visible worktree whose worktree root does not exist', async () => {
    const current = worktreeOf('current')
    const missing = descriptorOf('w-gone', currentProjectId, 'running', join(root, 'missing'))

    expect(await getActiveIssues(sourceOf(currentDescriptor(current), [missing]))).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [],
    })
  })

  it('twenty_one_active_worktrees_capped_twenty_one_omitted', async () => {
    const current = worktreeOf('current')
    const active = Array.from({ length: 21 }, (_, index) => {
      const worktree = worktreeOf(`active-${index + 1}`, planOf(`#${index + 1}`, 'in_progress'))
      return descriptorOf(`w-${index + 1}`, currentProjectId, 'running', worktree)
    })

    const reply = await getActiveIssues(sourceOf(currentDescriptor(current), active))

    if (reply.kind !== 'active-issues') throw new Error('expected an active-issues reply')
    expect(reply.entries.map(({ workspaceId }) => workspaceId)).toEqual(
      Array.from({ length: 20 }, (_, index) => `w-${index + 1}`),
    )
    expect(reply.omittedActiveIssues).toBe(1)
  })

  it('reports no omitted active issue at twenty worktrees', async () => {
    const current = worktreeOf('current')
    const active = Array.from({ length: 20 }, (_, index) => {
      const worktree = worktreeOf(`active-${index + 1}`, planOf(`#${index + 1}`, 'in_progress'))
      return descriptorOf(`w-${index + 1}`, currentProjectId, 'running', worktree)
    })

    const reply = await getActiveIssues(sourceOf(currentDescriptor(current), active))

    if (reply.kind !== 'active-issues') throw new Error('expected an active-issues reply')
    expect(reply.entries).toHaveLength(20)
    expect(reply.omittedActiveIssues).toBe(0)
  })

  it('reads only the plan of the active worktree past the cap', async () => {
    const current = worktreeOf('current')
    const active = Array.from({ length: 21 }, (_, index) => {
      const worktree = worktreeOf(`active-${index + 1}`, planOf(`#${index + 1}`, 'in_progress'), (agentFlow) => {
        writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLine}\n`)
      })
      return descriptorOf(`w-${index + 1}`, currentProjectId, 'running', worktree)
    })
    const opened: string[] = []
    const spyIo: ReadIo = {
      ...fs,
      openSync: ((path: fs.PathLike, flag: number) => {
        opened.push(String(path))
        return fs.openSync(path, flag)
      }) as ReadIo['openSync'],
    }

    const reply = await createGetActiveIssues({ io: spyIo, now: () => now, home: join(root, 'home') })(
      { workspaceId: currentWorkspaceId },
      sourceOf(currentDescriptor(current), active),
    )

    if (reply.kind !== 'active-issues') throw new Error('expected an active-issues reply')
    expect(reply.entries).toHaveLength(20)
    const droppedFolder = join(root, 'active-21', '.agent-flow')
    expect(opened.filter((path) => path.startsWith(droppedFolder))).toEqual([join(droppedFolder, 'plan.json')])
  })

  it('reads each kept worktree plan once', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'))
    const opened: string[] = []
    const spyIo: ReadIo = {
      ...fs,
      openSync: ((path: fs.PathLike, flag: number) => {
        opened.push(String(path))
        return fs.openSync(path, flag)
      }) as ReadIo['openSync'],
    }

    const reply = await createGetActiveIssues({ io: spyIo, now: () => now, home: join(root, 'home') })(
      { workspaceId: currentWorkspaceId },
      sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)]),
    )

    if (reply.kind !== 'active-issues') throw new Error('expected an active-issues reply')
    expect(reply.entries).toHaveLength(1)
    expect(opened.filter((path) => path === join(visible, '.agent-flow', 'plan.json'))).toHaveLength(1)
  })

  it('reads neither path nor plan of other-project and host-done worktrees', async () => {
    const current = worktreeOf('current')
    const other = worktreeOf('other', planOf('#43', 'in_progress'))
    const done = worktreeOf('done', planOf('#44', 'in_progress'))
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
      descriptorOf('w-other', otherProjectId, 'running', other),
      descriptorOf('w-done', currentProjectId, 'done', done),
    ]

    await createGetActiveIssues({ io: spyIo, now: () => now, home: join(root, 'home') })(
      { workspaceId: currentWorkspaceId },
      sourceOf(currentDescriptor(current), listed),
    )

    expect(resolved.filter((path) => path === other || path === done)).toEqual([])
    expect(
      opened.filter((path) => path.startsWith(join(other, '.agent-flow')) || path.startsWith(join(done, '.agent-flow'))),
    ).toEqual([])
  })

  it('descriptor_sentinels_not_disclosed', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'))
    const sentinelPath = join(root, 'sentinel-path-7f3a')
    const sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const planted = {
      id: 'w-42',
      projectId: currentProjectId,
      status: 'running',
      project: {
        checkout: {
          worktreeRoot: visible,
          cwd: sentinelPath,
          mainRepoRoot: sentinelPath,
          remoteUrl: sentinelUrl,
        },
      },
      projectRootPath: sentinelPath,
      workspaceDirectory: sentinelPath,
      gitRuntime: { remoteUrl: sentinelUrl },
    }

    const projection = workspaceDescriptorOf(planted)
    expect(projection).toEqual({
      workspaceId: 'w-42',
      projectId: currentProjectId,
      status: 'running',
      worktreeRoot: visible,
    })

    const reply = await getActiveIssues(sourceOf(currentDescriptor(current), [planted]))
    expect(reply).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [
        expect.objectContaining({
          workspaceId: 'w-42',
          snapshot: expect.objectContaining({ issue: '#42' }),
        }),
      ],
    })
    const serialized = JSON.stringify({ projection, reply })
    expect(serialized).not.toContain(sentinelPath)
    expect(serialized).not.toContain(sentinelUrl)
  })

  it('discovery_entry_carries_attention_of_readable_issue', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'))
    const source = sourceOf(currentDescriptor(current), [
      descriptorOf('w-42', currentProjectId, 'needs_input', visible),
    ])

    const reply = await getActiveIssues(source)

    expect(reply).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [
        {
          workspaceId: 'w-42',
          attention: 'waiting_on_you',
          snapshot: expect.objectContaining({ issue: '#42', title: 'Plan #42' }),
        },
      ],
    })
  })

  it('discovery_entry_unknown_for_stopped_host_with_blocking_and_looping', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'), (agentFlow) => {
      writeFileSync(join(agentFlow, 'requests.jsonl'), `${requestLine}\n`)
    })
    writeLoopingFacts(visible)
    const source = sourceOf(currentDescriptor(current), [
      descriptorOf('w-42', currentProjectId, 'failed', visible),
    ])

    const reply = await getActiveIssues(source)

    expect(reply).toEqual({
      kind: 'active-issues',
      scope: 'current-project',
      omittedActiveIssues: 0,
      entries: [
        {
          workspaceId: 'w-42',
          attention: 'unknown',
          snapshot: expect.objectContaining({
            issue: '#42',
            title: 'Plan #42',
            errors: [],
            queue: [expect.objectContaining({ id: 'r-42', blocking: true })],
            steps: [expect.objectContaining({ id: 's1', looping: true })],
          }),
        },
      ],
    })
  })

  it('discovery_current_workspace_fallback_entry_carries_attention', async () => {
    const current = worktreeOf('current', planOf('#42', 'in_progress'))
    const source: ActiveIssueSource = {
      ref: () => ({ refresh: async () => descriptorOf(currentWorkspaceId, currentProjectId, 'needs_input', current) }),
      list: async () => Promise.reject(new Error('permission denied')),
    }

    const reply = await getActiveIssues(source)

    expect(reply).toEqual({
      kind: 'active-issues',
      scope: 'current-workspace-only',
      omittedActiveIssues: 0,
      entries: [
        {
          workspaceId: currentWorkspaceId,
          attention: 'waiting_on_you',
          label: 'Current workspace only',
          snapshot: expect.objectContaining({ issue: '#42', title: 'Plan #42' }),
        },
      ],
    })
  })
})
