import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGetActiveIssues } from './get-active-issues'
import type { ActiveIssueDescriptor, ActiveIssueSource } from './get-active-issues'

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
      entries: [
        {
          workspaceId: 'w-42',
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

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [] })
  })

  it('worktree_without_plan_omitted', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible')
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [] })
  })

  it('all_steps_done_omitted', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'done'))
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [] })
  })

  it('unreadable_requests_keeps_snapshot_error', async () => {
    const current = worktreeOf('current')
    const visible = worktreeOf('visible', planOf('#42', 'in_progress'), (agentFlow) => {
      mkdirSync(join(agentFlow, 'requests.jsonl'))
    })
    const source = sourceOf(currentDescriptor(current), [descriptorOf('w-42', currentProjectId, 'running', visible)])

    expect(await getActiveIssues(source)).toEqual({
      kind: 'active-issues',
      entries: [
        {
          workspaceId: 'w-42',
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

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [] })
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

  it('returns no entries when the host refuses to list worktrees', async () => {
    const current = worktreeOf('current')
    const source: ActiveIssueSource = {
      ref: () => ({ refresh: async () => currentDescriptor(current) }),
      list: async () => Promise.reject(new Error('permission denied')),
    }

    expect(await getActiveIssues(source)).toEqual({ kind: 'active-issues', entries: [] })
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
      entries: [],
    })
  })

  it('omits a visible worktree whose worktree root does not exist', async () => {
    const current = worktreeOf('current')
    const missing = descriptorOf('w-gone', currentProjectId, 'running', join(root, 'missing'))

    expect(await getActiveIssues(sourceOf(currentDescriptor(current), [missing]))).toEqual({
      kind: 'active-issues',
      entries: [],
    })
  })
})
