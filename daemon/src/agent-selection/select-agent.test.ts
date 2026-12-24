import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ActiveIssueDescriptor, ActiveIssueSource } from '../active-issues'
import type { AgentSource } from '../snapshot/agent-status'
import { createListRunningAgents, createSelectAgent } from './select-agent'

const currentProjectId = 'project-current'
const otherProjectId = 'project-other'

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'select-agent-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const worktreeOf = (name: string, plan?: unknown): string => {
  const worktree = join(root, name)
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  if (plan !== undefined) writeFileSync(join(worktree, '.agent-flow', 'plan.json'), JSON.stringify(plan))
  return worktree
}

const planOf = (status: 'todo' | 'in_progress' | 'done'): unknown => ({
  issue: '#42',
  title: 'Active issue',
  steps: [
    {
      id: 's1',
      title: 'Implementation',
      role: 'dev-a',
      status,
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    },
  ],
})

const descriptorOf = (id: string, projectId: string, worktreeRoot: string): ActiveIssueDescriptor => ({
  id,
  name: `Name of ${id}`,
  projectId,
  status: 'running',
  project: { checkout: { worktreeRoot } },
})

const workspacesOf = (
  entries: readonly ActiveIssueDescriptor[],
  list = async (): Promise<{ readonly entries: readonly ActiveIssueDescriptor[] }> => ({ entries }),
): ActiveIssueSource => ({
  ref: (workspaceId) => ({ refresh: async () => entries.find(({ id }) => id === workspaceId) ?? null }),
  list: () => list(),
})

const agentsOf = (statuses: readonly (readonly [string, string | null])[]): AgentSource => ({
  list: async () => ({
    entries: statuses.map(([worktreeRoot, status]) => ({
      agent: { status },
      project: { checkout: { worktreeRoot } },
    })),
  }),
})

const failingAgents: AgentSource = { list: async () => Promise.reject(new Error('host down')) }

const select = createSelectAgent({ io: fs })
const list = createListRunningAgents({ io: fs })

describe('selectAgent', () => {
  it('select_agent_handler_refuses_each_ineligible_choice', async () => {
    const current = worktreeOf('current')
    const idle = worktreeOf('idle')
    const closed = worktreeOf('closed')
    const failed = worktreeOf('failed')
    const foreign = worktreeOf('foreign')
    const planned = worktreeOf('planned', planOf('in_progress'))
    const entries = [
      descriptorOf('w-current', currentProjectId, current),
      descriptorOf('w-idle', currentProjectId, idle),
      descriptorOf('w-closed', currentProjectId, closed),
      descriptorOf('w-failed', currentProjectId, failed),
      descriptorOf('w-foreign', otherProjectId, foreign),
      descriptorOf('w-planned', currentProjectId, planned),
      descriptorOf('w-unrooted', currentProjectId, join(root, 'gone')),
    ]
    const workspaces = workspacesOf(entries)
    const agents = agentsOf([
      [idle, 'idle'],
      [closed, 'closed'],
      [failed, 'error'],
      [foreign, 'running'],
      [planned, 'running'],
    ])
    const cases: readonly (readonly [string, string, string])[] = [
      ['an idle host agent', 'w-idle', 'ineligible-agent'],
      ['a closed host agent', 'w-closed', 'ineligible-agent'],
      ['an errored host agent', 'w-failed', 'ineligible-agent'],
      ["another project's worktree", 'w-foreign', 'ineligible-agent'],
      ['a worktree with a plan', 'w-planned', 'ineligible-agent'],
      ['an unknown worktree', 'w-missing', 'unknown-worktree'],
      ['a worktree whose root cannot be resolved', 'w-unrooted', 'unknown-worktree'],
    ]
    for (const [context, chosenWorkspaceId, reason] of cases) {
      const reply = await select({ workspaceId: 'w-current', chosenWorkspaceId }, workspaces, agents)
      expect(reply, context).toEqual({ kind: 'refused', reason })
    }
  })

  it('selects_a_plan_less_running_agent_and_returns_its_label_and_state', async () => {
    const current = worktreeOf('current')
    const target = worktreeOf('target')
    const workspaces = workspacesOf([
      descriptorOf('w-current', currentProjectId, current),
      descriptorOf('w7', currentProjectId, target),
    ])
    const agents = agentsOf([[target, 'running']])

    expect(await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w7' }, workspaces, agents)).toEqual({
      kind: 'selected',
      selection: { workspaceId: 'w7', label: 'Name of w7', state: 'running' },
    })
  })

  it('selects_an_initializing_agent', async () => {
    const current = worktreeOf('current')
    const target = worktreeOf('target')
    const workspaces = workspacesOf([
      descriptorOf('w-current', currentProjectId, current),
      descriptorOf('w7', currentProjectId, target),
    ])
    const agents = agentsOf([[target, 'initializing']])

    expect(await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w7' }, workspaces, agents)).toEqual({
      kind: 'selected',
      selection: { workspaceId: 'w7', label: 'Name of w7', state: 'running' },
    })
  })

  it('refuses_when_the_agents_host_fails', async () => {
    const current = worktreeOf('current')
    const target = worktreeOf('target')
    const workspaces = workspacesOf([
      descriptorOf('w-current', currentProjectId, current),
      descriptorOf('w7', currentProjectId, target),
    ])

    expect(await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w7' }, workspaces, failingAgents)).toEqual({
      kind: 'refused',
      reason: 'ineligible-agent',
    })
  })

  it('refuses_when_the_current_workspace_is_unknown_or_has_no_project', async () => {
    const current = worktreeOf('current')
    const unknown = workspacesOf([descriptorOf('w7', currentProjectId, current)])
    const projectless = workspacesOf([
      descriptorOf('w-current', '', current),
      descriptorOf('w7', '', current),
    ])

    expect(await select({ workspaceId: 'w-missing', chosenWorkspaceId: 'w7' }, unknown, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
    expect(await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w7' }, projectless, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses_a_malformed_request', async () => {
    const workspaces = workspacesOf([])

    for (const request of [null, {}, { workspaceId: 'w1' }, { workspaceId: 'w1', chosenWorkspaceId: '' }, { workspaceId: 'w1', chosenWorkspaceId: 'w7', extra: 1 }]) {
      expect(await select(request, workspaces, agentsOf([]))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
    }
  })

  it('refuses_when_the_host_workspace_lookup_rejects', async () => {
    const workspaces: ActiveIssueSource = {
      ref: () => ({ refresh: async () => Promise.reject(new Error('host down')) }),
      list: async () => ({ entries: [] }),
    }

    expect(await select({ workspaceId: 'w1', chosenWorkspaceId: 'w7' }, workspaces, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses_when_a_worktree_descriptor_has_no_usable_root', async () => {
    const current = worktreeOf('current')
    const workspaces = workspacesOf([
      descriptorOf('w-current', currentProjectId, current),
      { id: 'w7', projectId: currentProjectId, status: 'running', project: null },
    ])

    expect(await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w7' }, workspaces, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })
})

describe('listRunningAgents', () => {
  it('lists_only_the_eligible_running_agents_of_the_current_project', async () => {
    const current = worktreeOf('current')
    const running = worktreeOf('running')
    const initializing = worktreeOf('initializing')
    const idle = worktreeOf('idle')
    const foreign = worktreeOf('foreign')
    const planned = worktreeOf('planned', planOf('done'))
    const unrooted = join(root, 'gone')
    const malformed = worktreeOf('malformed')
    writeFileSync(join(malformed, '.agent-flow', 'plan.json'), '{not json')
    const entries = [
      descriptorOf('w-current', currentProjectId, current),
      { ...descriptorOf('w-running', currentProjectId, running), title: 'Title of w-running' },
      descriptorOf('w-initializing', currentProjectId, initializing),
      descriptorOf('w-idle', currentProjectId, idle),
      descriptorOf('w-foreign', otherProjectId, foreign),
      descriptorOf('w-planned', currentProjectId, planned),
      descriptorOf('w-unrooted', currentProjectId, unrooted),
      descriptorOf('w-malformed', currentProjectId, malformed),
      { id: 'w-noroot', projectId: currentProjectId, status: 'running', project: null },
    ]
    const agents = agentsOf([
      [running, 'running'],
      [initializing, 'initializing'],
      [idle, 'idle'],
      [foreign, 'running'],
      [planned, 'running'],
      [malformed, 'running'],
    ])

    expect(await list({ workspaceId: 'w-current' }, workspacesOf(entries), agents)).toEqual({
      kind: 'running-agents',
      choices: [
        { workspaceId: 'w-running', label: 'Title of w-running', state: 'running' },
        { workspaceId: 'w-initializing', label: 'Name of w-initializing', state: 'running' },
        { workspaceId: 'w-malformed', label: 'Name of w-malformed', state: 'running' },
      ],
    })
  })

  it('caps_the_listed_choices_at_twenty', async () => {
    const current = worktreeOf('current')
    const entries = [descriptorOf('w-current', currentProjectId, current)]
    const statuses: (readonly [string, string | null])[] = [[current, 'running']]
    for (let index = 1; index <= 21; index += 1) {
      const worktree = worktreeOf(`w-${index}`)
      entries.push(descriptorOf(`w-${index}`, currentProjectId, worktree))
      statuses.push([worktree, 'running'])
    }

    const reply = await list({ workspaceId: 'w-current' }, workspacesOf(entries), agentsOf(statuses))

    expect(reply.kind).toBe('running-agents')
    if (reply.kind !== 'running-agents') return
    expect(reply.choices.map(({ workspaceId }) => workspaceId)).toEqual([
      'w-current',
      ...Array.from({ length: 19 }, (_, index) => `w-${index + 1}`),
    ])
  })

  it('returns_no_choices_when_the_host_refuses_enumeration', async () => {
    const current = worktreeOf('current')
    const workspaces = workspacesOf([descriptorOf('w-current', currentProjectId, current)], async () =>
      Promise.reject(new Error('permission denied')),
    )

    expect(await list({ workspaceId: 'w-current' }, workspaces, agentsOf([]))).toEqual({
      kind: 'running-agents',
      choices: [],
    })
  })

  it('returns_no_choices_when_the_agents_host_fails', async () => {
    const current = worktreeOf('current')
    const running = worktreeOf('running')
    const workspaces = workspacesOf([
      descriptorOf('w-current', currentProjectId, current),
      descriptorOf('w-running', currentProjectId, running),
    ])

    expect(await list({ workspaceId: 'w-current' }, workspaces, failingAgents)).toEqual({
      kind: 'running-agents',
      choices: [],
    })
  })

  it('refuses_the_list_when_the_current_workspace_is_unknown_or_the_request_is_malformed', async () => {
    const current = worktreeOf('current')
    const workspaces = workspacesOf([descriptorOf('w7', currentProjectId, current)], async () => ({ entries: [] }))

    expect(await list({ workspaceId: 'w-missing' }, workspaces, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
    expect(await list(null, workspaces, agentsOf([]))).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
    expect(await list({ workspaceId: '' }, workspaces, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })

  it('refuses_the_list_when_the_current_workspace_lookup_rejects', async () => {
    const workspaces: ActiveIssueSource = {
      ref: () => ({ refresh: async () => Promise.reject(new Error('host down')) }),
      list: async () => ({ entries: [] }),
    }

    expect(await list({ workspaceId: 'w1' }, workspaces, agentsOf([]))).toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
  })
})
