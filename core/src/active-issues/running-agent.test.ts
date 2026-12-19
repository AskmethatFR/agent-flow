import { describe, expect, it } from 'vitest'
import {
  MAX_RUNNING_AGENTS,
  runningAgentChoiceOf,
  runningAgentChoicesOf,
  runningAgentLabelOf,
} from './running-agent'
import type { RunningAgentCandidate } from './running-agent'

const planOf = (statuses: readonly ('todo' | 'in_progress' | 'done')[]): string =>
  JSON.stringify({
    issue: '#42',
    title: 'Plan',
    steps: statuses.map((status, index) => ({
      id: `s${index + 1}`,
      title: `Step ${index + 1}`,
      role: 'dev-a',
      status,
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    })),
  })

const candidateOf = (extra: Partial<RunningAgentCandidate> = {}): RunningAgentCandidate => ({
  workspaceId: 'w7',
  projectId: 'project-current',
  agentStatus: 'running',
  plan: { unavailable: 'missing' },
  ...extra,
})

const choiceOf = (extra: Partial<RunningAgentCandidate> = {}) =>
  runningAgentChoiceOf(candidateOf(extra), 'project-current')

describe('runningAgentLabelOf', () => {
  it('builds the label from the workspace id', () => {
    expect(runningAgentLabelOf('w7')).toBe('Running agent · w7')
  })
})

describe('runningAgentChoiceOf', () => {
  it('builds a running choice for a plan-less running or initializing agent of the current project', () => {
    for (const agentStatus of ['running', 'initializing']) {
      expect(choiceOf({ agentStatus })).toEqual({
        workspaceId: 'w7',
        label: 'Running agent · w7',
        state: 'running',
      })
    }
  })

  it.each(['idle', 'error', 'closed', '', 'needs_input', 'attention', 'unknown'])(
    'refuses a plan-less agent whose host status is %j',
    (agentStatus) => {
      expect(choiceOf({ agentStatus })).toBeNull()
    },
  )

  it('refuses an agent of another project even when it is plan-less and running', () => {
    expect(choiceOf({ projectId: 'project-other' })).toBeNull()
  })

  it.each([['todo'], ['in_progress'], ['done'], []])(
    'refuses a worktree whose accepted plan has steps %j',
    (...statuses) => {
      expect(choiceOf({ plan: planOf(statuses as ('todo' | 'in_progress' | 'done')[]) })).toBeNull()
    },
  )

  it('refuses a worktree with an accepted plan even when its agent is running', () => {
    expect(choiceOf({ plan: planOf(['in_progress']), agentStatus: 'running' })).toBeNull()
  })

  it.each(['{not json', JSON.stringify({ issue: '#42', steps: [{ id: 's1', status: 'bogus' }] })])(
    'treats a malformed plan as plan-less',
    (plan) => {
      expect(choiceOf({ plan })).not.toBeNull()
    },
  )

  it('treats an unreadable plan file as plan-less', () => {
    expect(choiceOf({ plan: { unavailable: 'unreadable' } })).not.toBeNull()
  })
})

describe('runningAgentChoicesOf', () => {
  it('keeps only eligible choices in candidate order', () => {
    const candidates = [
      candidateOf({ workspaceId: 'w1' }),
      candidateOf({ workspaceId: 'w2', agentStatus: 'idle' }),
      candidateOf({ workspaceId: 'w3', projectId: 'project-other' }),
      candidateOf({ workspaceId: 'w4', plan: planOf(['todo']) }),
      candidateOf({ workspaceId: 'w5', agentStatus: 'initializing' }),
    ]

    expect(runningAgentChoicesOf(candidates, 'project-current')).toEqual([
      { workspaceId: 'w1', label: 'Running agent · w1', state: 'running' },
      { workspaceId: 'w5', label: 'Running agent · w5', state: 'running' },
    ])
  })

  it('caps the choices at twenty', () => {
    const candidates = Array.from({ length: 21 }, (_, index) =>
      candidateOf({ workspaceId: `w${index + 1}` }),
    )

    const choices = runningAgentChoicesOf(candidates, 'project-current')

    expect(MAX_RUNNING_AGENTS).toBe(20)
    expect(choices).toHaveLength(20)
    expect(choices.at(-1)?.workspaceId).toBe('w20')
  })

  it('keeps twenty choices when exactly twenty are eligible', () => {
    const candidates = Array.from({ length: 20 }, (_, index) =>
      candidateOf({ workspaceId: `w${index + 1}` }),
    )

    expect(runningAgentChoicesOf(candidates, 'project-current')).toHaveLength(20)
  })
})
