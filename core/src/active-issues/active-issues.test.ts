import { describe, expect, it } from 'vitest'
import { activeWorktreesOf } from './active-issues'
import type { WorktreeCandidate } from './active-issues'

const planOf = (statuses: readonly ('todo' | 'in_progress' | 'done')[]): string =>
  JSON.stringify({
    issue: '#42',
    title: 'Active issue',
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

const candidateOf = (extra: Partial<WorktreeCandidate & { id: string }> = {}): WorktreeCandidate & { id: string } => ({
  id: 'candidate',
  projectId: 'project-current',
  plan: planOf(['in_progress']),
  ...extra,
})

const candidatesOf = (count: number, prefix = 'candidate'): (WorktreeCandidate & { id: string })[] =>
  Array.from({ length: count }, (_, index) => candidateOf({ id: `${prefix}-${index + 1}` }))

const keptIds = (candidates: readonly (WorktreeCandidate & { id: string })[]): string[] =>
  activeWorktreesOf(candidates, 'project-current').kept.map(({ id }) => id)

describe('activeWorktreesOf', () => {
  it('omits a candidate whose plan is not a valid plan', () => {
    expect(keptIds([candidateOf({ plan: 'not json' })])).toEqual([])
  })

  it('omits a candidate whose accepted plan has no step', () => {
    expect(keptIds([candidateOf({ plan: planOf([]) })])).toEqual([])
  })

  it('keeps a candidate with a done step as long as another step is unfinished', () => {
    expect(keptIds([candidateOf({ plan: planOf(['done', 'todo']) })])).toEqual(['candidate'])
  })

  it.each(['running', 'attention', 'needs_input', 'failed', undefined, null])(
    'keeps a candidate whose host status is %s',
    (hostStatus) => {
      expect(keptIds([candidateOf({ hostStatus })])).toEqual(['candidate'])
    },
  )

  it('omits a candidate the host marked done', () => {
    expect(keptIds([candidateOf({ hostStatus: 'done' })])).toEqual([])
  })

  it('omits a candidate from another project', () => {
    expect(keptIds([candidateOf({ projectId: 'project-other' })])).toEqual([])
  })

  it('caps the selection at twenty active worktrees and counts the rest as omitted', () => {
    const selection = activeWorktreesOf(candidatesOf(21), 'project-current')

    expect(selection.kept.map(({ id }) => id)).toEqual(candidatesOf(20).map(({ id }) => id))
    expect(selection.omitted).toBe(1)
  })

  it('plain_and_plan_share_cap', () => {
    const plain = (id: string) =>
      candidateOf({ id, plan: { unavailable: 'missing' }, agentStatus: 'running' })
    const selection = activeWorktreesOf(
      [...candidatesOf(19), plain('plain-1'), plain('plain-2')],
      'project-current',
    )

    expect(selection.kept.map(({ id }) => id)).toEqual([
      ...candidatesOf(19).map(({ id }) => id),
      'plain-1',
    ])
    expect(selection.omitted).toBe(1)
  })

  it('reports no omitted worktree when the active count reaches the cap', () => {
    expect(activeWorktreesOf(candidatesOf(20), 'project-current').omitted).toBe(0)
  })

  it('counts only active worktrees towards the cap and the omitted count', () => {
    const inactive = candidatesOf(3, 'inactive').map((candidate) => candidateOf({ ...candidate, hostStatus: 'done' }))
    const selection = activeWorktreesOf([...inactive, ...candidatesOf(21)], 'project-current')

    expect(selection.kept).toHaveLength(20)
    expect(selection.omitted).toBe(1)
  })
})
