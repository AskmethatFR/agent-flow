import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLocalWorktreeSource } from '../active-issues/source'
import type { LocalWorktreeDescriptor } from '../active-issues/worktrees'
import { createFollowIssue } from './follow-issue'

const now = new Date('2026-12-01T10:00:00.000Z')
const projectId = 'project-current'

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'local-issue-follow-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const descriptorOf = (id: string, worktreeRoot: string): LocalWorktreeDescriptor => ({
  id,
  projectId,
  status: 'running',
  worktreeRoot,
})

const worktreeOf = (name: string, plan?: unknown): string => {
  const worktree = join(root, name)
  const agentFlow = join(worktree, '.agent-flow')
  mkdirSync(agentFlow, { recursive: true })
  if (plan !== undefined) writeFileSync(join(agentFlow, 'plan.json'), JSON.stringify(plan))
  return worktree
}

describe('standalone issue follow', () => {
  it('standalone_follow_shows_issue_title_ordered_steps_current_step_and_time_spent', async () => {
    const current = worktreeOf('current')
    const active = worktreeOf('active', {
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
    })
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [
      descriptorOf('w-active', active),
    ])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    const reply = await followIssue({ workspaceId: 'w-active' }, source)

    expect(reply).toEqual({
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

  it('standalone_follow_shows_step_decisions_and_empty_decisions_for_other_step', async () => {
    const current = worktreeOf('current-decisions')
    const active = worktreeOf('active-decisions', {
      issue: '#313',
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Design',
          role: 'architect',
          status: 'done',
          origin: 'planned',
          startedAt: null,
          endedAt: null,
        },
        {
          id: 's2',
          title: 'Implement',
          role: 'dev-a',
          status: 'todo',
          origin: 'planned',
          startedAt: null,
          endedAt: null,
        },
      ],
    })
    writeFileSync(
      join(active, '.agent-flow', 'decisions.jsonl'),
      `${JSON.stringify({
        at: '2026-12-01T09:30:00.000Z',
        step: 's1',
        role: 'architect',
        kind: 'decision',
        title: 'Use a Map',
        why: 'Lookups stay direct',
        rejected: ['Use a list'],
        confidence: 'high',
      })}\n`,
    )
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [
      descriptorOf('w-active', active),
    ])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    const reply = await followIssue({ workspaceId: 'w-active' }, source)

    expect(reply).toEqual({
      kind: 'issue-follow',
      detail: {
        title: 'Add login',
        steps: [
          {
            id: 's1',
            title: 'Design',
            status: 'done',
            timeSpent: null,
            decisions: [
              {
                title: 'Use a Map',
                why: 'Lookups stay direct',
                rejected: ['Use a list'],
                role: 'architect',
                model: null,
                kind: 'decision',
                confidence: 'high',
                at: null,
              },
            ],
          },
          { id: 's2', title: 'Implement', status: 'todo', timeSpent: null, decisions: [] },
        ],
        currentStepId: null,
        errors: [],
      },
    })
  })

  it('standalone_follow_reports_file_and_line_error_and_keeps_readable_data', async () => {
    const current = worktreeOf('current-contract-error')
    const active = worktreeOf('active-contract-error', {
      issue: '#314',
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Design',
          role: 'architect',
          status: 'done',
          origin: 'planned',
          startedAt: null,
          endedAt: null,
        },
        {
          id: 's2',
          title: 'Implement',
          role: 'dev-a',
          status: 'todo',
          origin: 'planned',
          startedAt: null,
          endedAt: null,
        },
      ],
    })
    const decision = (title: string) => ({
      title,
      why: 'Lookups stay direct',
      rejected: ['Use a list'],
      role: 'architect',
      kind: 'decision',
      confidence: 'high',
      at: null,
    })
    const shownDecision = (title: string) => ({ ...decision(title), model: null })
    const lineOf = (title: string) =>
      JSON.stringify({
        step: 's1',
        ...decision(title),
        at: '2026-12-01T09:30:00.000Z',
      })
    const firstLine = lineOf('Use a Map')
    const replacedLine = lineOf('Replace this line')
    const lastLine = lineOf('Keep valid data')
    const badLine = '{not json'
    const decisionsPath = join(active, '.agent-flow', 'decisions.jsonl')
    writeFileSync(decisionsPath, `${firstLine}\n${replacedLine}\n${lastLine}\n`)
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [
      descriptorOf('w-active', active),
    ])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    const initialReply = await followIssue({ workspaceId: 'w-active' }, source)

    expect(initialReply.kind).toBe('issue-follow')
    writeFileSync(decisionsPath, `${firstLine}\n${badLine}\n${lastLine}\n`)
    const reply = await followIssue({ workspaceId: 'w-active' }, source)

    expect(reply).toEqual({
      kind: 'issue-follow',
      detail: {
        title: 'Add login',
        steps: [
          {
            id: 's1',
            title: 'Design',
            status: 'done',
            timeSpent: null,
            decisions: [shownDecision('Use a Map'), shownDecision('Keep valid data')],
          },
          { id: 's2', title: 'Implement', status: 'todo', timeSpent: null, decisions: [] },
        ],
        currentStepId: null,
        errors: [{ file: 'decisions.jsonl', location: 2, field: null, message: 'is not valid JSON' }],
      },
    })
    const serialized = JSON.stringify(reply)
    expect(serialized).not.toContain(badLine)
    expect(serialized).not.toContain(root)
  })

  it('standalone_follow_refreshes_current_step_time_spent_and_decisions_without_reselection', async () => {
    const current = worktreeOf('current-refresh')
    const active = worktreeOf('active-refresh', {
      issue: '#315',
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Design',
          role: 'architect',
          status: 'in_progress',
          origin: 'planned',
          startedAt: '2026-12-01T09:00:00.000Z',
          endedAt: null,
        },
        {
          id: 's2',
          title: 'Implement',
          role: 'dev-a',
          status: 'todo',
          origin: 'planned',
          startedAt: null,
          endedAt: null,
        },
      ],
    })
    const decision = (title: string) => ({
      title,
      why: 'Lookups stay direct',
      rejected: ['Use a list'],
      role: 'architect',
      kind: 'decision',
      confidence: 'high',
      at: null,
    })
    const shownDecision = (title: string) => ({ ...decision(title), model: null })
    const lineOf = (step: string, title: string) =>
      JSON.stringify({
        step,
        ...decision(title),
        at: '2026-12-01T09:30:00.000Z',
      })
    const decisionsPath = join(active, '.agent-flow', 'decisions.jsonl')
    writeFileSync(decisionsPath, `${lineOf('s1', 'Use a Map')}\n`)
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [
      descriptorOf('w-active', active),
    ])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    const initialReply = await followIssue({ workspaceId: 'w-active' }, source)

    expect(initialReply.kind).toBe('issue-follow')
    if (initialReply.kind !== 'issue-follow') return
    expect(initialReply.detail.currentStepId).toBe('s1')
    expect(initialReply.detail.steps[0]?.timeSpent).toEqual({ label: '1 h', milliseconds: 3_600_000 })
    expect(initialReply.detail.steps[0]?.decisions).toEqual([shownDecision('Use a Map')])
    writeFileSync(
      join(active, '.agent-flow', 'plan.json'),
      JSON.stringify({
        issue: '#315',
        title: 'Add login',
        steps: [
          {
            id: 's1',
            title: 'Design',
            role: 'architect',
            status: 'done',
            origin: 'planned',
            startedAt: '2026-12-01T09:00:00.000Z',
            endedAt: '2026-12-01T09:30:00.000Z',
          },
          {
            id: 's2',
            title: 'Implement',
            role: 'dev-a',
            status: 'in_progress',
            origin: 'planned',
            startedAt: '2026-12-01T09:30:00.000Z',
            endedAt: null,
          },
        ],
      }),
    )
    writeFileSync(
      decisionsPath,
      `${lineOf('s1', 'Use a Map')}\n${lineOf('s2', 'Use a Queue')}\n`,
    )

    const reply = await followIssue({ workspaceId: 'w-active' }, source)

    expect(reply).toEqual({
      kind: 'issue-follow',
      detail: {
        title: 'Add login',
        steps: [
          {
            id: 's1',
            title: 'Design',
            status: 'done',
            timeSpent: { label: '30 min', milliseconds: 1_800_000 },
            decisions: [shownDecision('Use a Map')],
          },
          {
            id: 's2',
            title: 'Implement',
            status: 'in_progress',
            timeSpent: { label: '30 min', milliseconds: 1_800_000 },
            decisions: [shownDecision('Use a Queue')],
          },
        ],
        currentStepId: 's2',
        errors: [],
      },
    })
  })

  it('standalone_follow_refuses_unadmitted_workspace_without_disclosure', async () => {
    const current = worktreeOf('current-unadmitted')
    const followed = worktreeOf('followed', {
      issue: '#316',
      title: 'Add login',
      steps: [
        {
          id: 's1',
          title: 'Design',
          role: 'architect',
          status: 'in_progress',
          origin: 'planned',
          startedAt: '2026-12-01T09:00:00.000Z',
          endedAt: null,
        },
      ],
    })
    const unadmitted = worktreeOf('unadmitted', {
      issue: '#317',
      title: 'Other project issue',
      steps: [
        {
          id: 's1',
          title: 'Design',
          role: 'architect',
          status: 'in_progress',
          origin: 'planned',
          startedAt: '2026-12-01T09:00:00.000Z',
          endedAt: null,
        },
      ],
    })
    const sentinelPath = join(root, 'sentinel-path-7f3a')
    const sentinelUrl = 'https://git.example.test/sentinel-repository-5e8f.git'
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [
      descriptorOf('w-followed', followed),
      {
        ...descriptorOf('w-unadmitted', unadmitted),
        projectId: 'project-other',
        path: sentinelPath,
        repositoryUrl: sentinelUrl,
      },
    ])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    const currentReply = await followIssue({ workspaceId: 'w-followed' }, source)
    const reply = await followIssue({ workspaceId: 'w-unadmitted' }, source)

    expect(reply).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
    expect(currentReply).toEqual({
      kind: 'issue-follow',
      detail: {
        title: 'Add login',
        steps: [
          {
            id: 's1',
            title: 'Design',
            status: 'in_progress',
            timeSpent: { label: '1 h', milliseconds: 3_600_000 },
            decisions: [],
          },
        ],
        currentStepId: 's1',
        errors: [],
      },
    })
    const serialized = JSON.stringify(reply)
    expect(serialized).not.toContain(sentinelPath)
    expect(serialized).not.toContain(sentinelUrl)
    expect(serialized).not.toContain('Other project issue')
  })

  it.each([null, undefined])('refuses_when_current_workspace_is_%s', async (current) => {
    const source = {
      current: async () => current,
      list: async () => ({ entries: [] }),
    }
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    await expect(followIssue({ workspaceId: 'w-active' }, source)).resolves.toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses_an_unknown_workspace_id', async () => {
    const current = worktreeOf('current-unknown')
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    await expect(followIssue({ workspaceId: 'w-missing' }, source)).resolves.toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses_a_selected_descriptor_with_an_invalid_root', async () => {
    const current = worktreeOf('current-invalid')
    const selected = { ...descriptorOf('w-active', current), worktreeRoot: 'relative' }
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [selected])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    await expect(followIssue({ workspaceId: 'w-active' }, source)).resolves.toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses_a_selected_worktree_whose_root_does_not_exist', async () => {
    const current = worktreeOf('current-missing-root')
    const missing = descriptorOf('w-active', join(root, 'missing'))
    const source = createLocalWorktreeSource(descriptorOf('w-current', current), [missing])
    const followIssue = createFollowIssue({ io: fs, now: () => now, home: join(root, 'home') })

    await expect(followIssue({ workspaceId: 'w-active' }, source)).resolves.toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })
})
