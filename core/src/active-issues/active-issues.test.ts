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

const candidateOf = (extra: Partial<WorktreeCandidate> = {}): WorktreeCandidate & { id: string } => ({
  id: 'candidate',
  projectId: 'project-current',
  plan: planOf(['in_progress']),
  ...extra,
})

const keptIds = (candidates: readonly (WorktreeCandidate & { id: string })[]): string[] =>
  activeWorktreesOf(candidates, 'project-current').map(({ id }) => id)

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
})
