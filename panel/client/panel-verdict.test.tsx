import { describe, expect, it } from 'vitest'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { SnapshotFiles } from '@agent-flow/core/snapshot'
import { renderPanel } from './testing/render-panel'

const NOW = new Date('2026-10-22T10:38:00Z')
const STARTED_AT = '2026-10-22T10:00:00Z'

const planOf = (): string =>
  JSON.stringify({
    issue: '#358',
    title: 'Read the verdict',
    steps: Array.from({ length: 7 }, (_, index) => ({
      id: `s${index + 1}`,
      title: index === 3 ? 'Implementation' : `Step ${index + 1}`,
      role: 'dev-a',
      status: index === 3 ? 'in_progress' : 'todo',
      origin: 'planned',
      startedAt: index === 3 ? STARTED_AT : null,
      endedAt: null,
    })),
  })

const planWithProposedOf = (): string => {
  const planned = Array.from({ length: 6 }, (_, index) => ({
    id: `s${index + 1}`,
    title: index === 3 ? 'Implementation' : `Step ${index + 1}`,
    role: 'dev-a',
    status: index === 3 ? 'in_progress' : 'todo',
    origin: 'planned',
    startedAt: index === 3 ? STARTED_AT : null,
    endedAt: null,
  }))
  const proposed = {
    id: 'p1',
    title: 'Proposed',
    role: 'dev-a',
    status: 'todo',
    origin: 'proposed',
    startedAt: null,
    endedAt: null,
  }
  return JSON.stringify({
    issue: '#363',
    title: 'Read the verdict',
    steps: [...planned.slice(0, 3), proposed, ...planned.slice(3)],
  })
}

const planWithoutCurrentOf = (): string =>
  JSON.stringify({
    issue: '#363',
    title: 'Read the verdict',
    steps: [
      {
        id: 's1',
        title: 'Done',
        role: 'dev-a',
        status: 'done',
        origin: 'planned',
        startedAt: STARTED_AT,
        endedAt: '2026-10-22T10:30:00Z',
      },
      {
        id: 's2',
        title: 'Not started',
        role: 'dev-a',
        status: 'todo',
        origin: 'planned',
        startedAt: null,
        endedAt: null,
      },
    ],
  })

const renderReply = async (reply: unknown) =>
  renderPanel(async (method) => {
    if (method === 'get-active-issues') {
      return { kind: 'active-issues', scope: 'current-project', entries: [], omittedActiveIssues: 0, attentionRefresh: 'poll' }
    }
    if (method === 'get-running-agents') return { kind: 'running-agents', choices: [] }
    if (method === 'get-snapshot') return reply
    throw new Error(`unexpected RPC ${method}`)
  })

const renderSnapshot = (files: SnapshotFiles) => renderReply({ kind: 'snapshot', snapshot: buildSnapshot(files, NOW) })

const requestsOf = (count: number, wait: number): string => {
  const at = new Date(NOW.getTime() - wait * 60_000).toISOString()
  return Array.from({ length: count }, (_, index) =>
    JSON.stringify({
      id: `r-${index + 1}`,
      at,
      step: 's4',
      role: 'dev-a',
      type: 'question',
      text: `Question ${index + 1}`,
      blocking: true,
    }),
  ).join('\n')
}

const unreadableRequestsOf = (count: number): string =>
  Array.from({ length: count }, (_, index) =>
    JSON.stringify({
      id: `r-${index + 1}`,
      at: 'yesterday',
      step: 's4',
      role: 'dev-a',
      type: 'question',
      text: `Question ${index + 1}`,
      blocking: true,
    }),
  ).join('\n')

type StepOptions = {
  readonly status: 'todo' | 'in_progress' | 'done'
  readonly origin?: 'planned' | 'proposed' | 'observed'
  readonly facts?: readonly { readonly origin: 'verified' | 'declared' | 'observed'; readonly source: string; readonly label: string }[]
  readonly id?: string
  readonly title?: string
}

const renderStep = async ({ status, origin = 'planned', facts = [], id = 's1', title = 'Status step' }: StepOptions) =>
  renderReply({
    kind: 'snapshot',
    snapshot: {
      issue: origin === 'observed' ? null : '#361',
      title: origin === 'observed' ? null : 'Status words',
      steps: [
        {
          id,
          title,
          role: 'dev-a',
          status,
          origin,
          timeSpent: null,
          decisions: [],
          omittedDecisions: 0,
          facts,
          omittedFacts: 0,
          ranTool: facts.some((fact) => fact.origin === 'verified'),
        },
      ],
      ...(origin === 'observed' ? { stepSource: 'observed' } : {}),
      currentStepId: null,
      currentAgent: null,
      ci: null,
      unattachedFacts: [],
      omittedUnattachedFacts: 0,
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: false,
      errors: [],
    },
  })

const statusAfter = (texts: readonly string[], title = 'Status step'): string | undefined => texts[texts.indexOf(title) + 1]

describe('panel verdict', () => {
  it.each([
    ['todo', 'Upcoming'],
    ['in_progress', 'In progress'],
    ['done', 'Done'],
  ] as const)('step_status_words_upcoming_in_progress_done', async (status, expected) => {
    const panel = await renderStep({ status })
    expect(statusAfter(panel.texts())).toBe(expected)
    expect(panel.texts()).not.toContain('todo')
    expect(panel.texts()).not.toContain('in_progress')
    await panel.unmount()
  })

  it('done_step_with_a_verified_fact_reads_done_verified', async () => {
    const panel = await renderStep({
      status: 'done',
      facts: [{ origin: 'verified', source: 'vitest', label: '3 of 3 passed' }],
    })
    expect(statusAfter(panel.texts())).toBe('Done · verified')
    await panel.unmount()
  })

  it('done_step_with_only_declared_facts_reads_done', async () => {
    const panel = await renderStep({
      status: 'done',
      facts: [{ origin: 'declared', source: 'decisions.jsonl', label: 'Use zod' }],
    })
    expect(statusAfter(panel.texts())).toBe('Done')
    await panel.unmount()
  })

  it('proposed_step_awaiting_approval_reads_proposed_waiting', async () => {
    const panel = await renderStep({ status: 'todo', origin: 'proposed' })
    expect(statusAfter(panel.texts())).toBe('Proposed · waiting for your approval')
    expect(panel.texts()).not.toContain('todo')
    await panel.unmount()
  })

  it.each([
    [{ status: 'in_progress', origin: 'proposed' }, 'In progress', 'Status step'],
    [{ status: 'done', origin: 'proposed' }, 'Done', 'Status step'],
    [
      { status: 'in_progress', origin: 'proposed', id: 's1.rework-1', title: 'Status step (rework 1)' },
      'In progress',
      'Status step (rework 1)',
    ],
  ] as const)('approved_proposed_step_and_rework_read_their_status_word', async (options, expected, title) => {
    const panel = await renderStep(options)
    expect(statusAfter(panel.texts(), title)).toBe(expected)
    expect(panel.texts()).not.toContain('Proposed · waiting for your approval')
    await panel.unmount()
  })

  it.each([
    [{ status: 'in_progress', origin: 'observed' }, 'In progress'],
    [
      {
        status: 'done',
        origin: 'observed',
        facts: [{ origin: 'observed', source: 'AskUserQuestion', label: 'Question: Which table? - Answer: orders' }],
      },
      'Done',
    ],
  ] as const)('observed_step_reads_its_status_word', async (options, expected) => {
    const panel = await renderStep(options)
    expect(statusAfter(panel.texts())).toBe(expected)
    expect(panel.texts()).not.toContain('in_progress')
    await panel.unmount()
  })

  it.each([
    [{ status: 'todo' }, 'Upcoming'],
    [{ status: 'in_progress' }, 'In progress'],
    [{ status: 'done' }, 'Done'],
    [{ status: 'done', facts: [{ origin: 'verified', source: 'vitest', label: '3 of 3 passed' }] }, 'Done · verified'],
    [{ status: 'todo', origin: 'proposed' }, 'Proposed · waiting for your approval'],
  ] as const)('bdd_panel_verdict_s4_through_panel', async (options, expected) => {
    const panel = await renderStep(options)
    expect(statusAfter(panel.texts())).toBe(expected)
    expect(panel.texts()).not.toContain('todo')
    expect(panel.texts()).not.toContain('in_progress')
    await panel.unmount()
  })

  it('bdd_panel_verdict_s1_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.startsWith('Step 4 of 7, Implementation for 38 min;')).toBe(true)
    await panel.unmount()
  })

  it('panel_verdict_says_three_of_five_scenarios_green', async () => {
    const text = JSON.stringify({
      at: '2026-10-22T10:38:00.000Z',
      tool: 'cucumber-js',
      step: 's4',
      attachment: 'role',
      role: 'dev-a',
      roleFrom: 'agent',
      passed: 3,
      total: 5,
      failedSuites: 0,
    })
    const panel = await renderSnapshot({
      plan: planOf(),
      verifiedFacts: { entries: [{ step: 's4', text }], unattached: [], errors: [] },
    })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict).toBe(
      'Step 4 of 7, Implementation for 38 min; 3 of 5 scenarios green (verified); nothing is waiting for you.',
    )
    await panel.unmount()
  })

  it('panel_verdict_says_four_of_five_scenarios_green', async () => {
    const entry = (passed: number) => JSON.stringify({
      at: '2026-10-22T10:38:00.000Z',
      tool: 'cucumber-js',
      step: 's4',
      attachment: 'role',
      role: 'dev-a',
      roleFrom: 'agent',
      passed,
      total: 5,
      failedSuites: 0,
    })
    const panel = await renderSnapshot({
      plan: planOf(),
      verifiedFacts: {
        entries: [
          { step: 's4', text: entry(3) },
          { step: 's4', text: entry(4) },
        ],
        unattached: [],
        errors: [],
      },
    })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict).toContain('4 of 5 scenarios green (verified);')
    await panel.unmount()
  })

  it('panel_verdict_omits_scenarios_with_vitest_fact_alone', async () => {
    const text = JSON.stringify({
      at: '2026-10-22T10:38:00.000Z',
      tool: 'vitest',
      step: 's4',
      attachment: 'role',
      role: 'dev-a',
      roleFrom: 'agent',
      passed: 3,
      total: 5,
      failedSuites: 0,
    })
    const panel = await renderSnapshot({
      plan: planOf(),
      verifiedFacts: { entries: [{ step: 's4', text }], unattached: [], errors: [] },
    })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict).not.toContain('scenarios green')
    await panel.unmount()
  })

  it('panel_verdict_omits_scenarios_without_fact', async () => {
    const panel = await renderSnapshot({ plan: planOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict).not.toContain('scenarios green')
    await panel.unmount()
  })

  it('bdd_panel_verdict_s5_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planWithProposedOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.startsWith('Step 4 of 6')).toBe(true)
    await panel.unmount()
  })

  it('bdd_panel_verdict_s6_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planWithoutCurrentOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict).not.toMatch(/Step \d+ of \d+/)
    expect(verdict.endsWith('Nothing is waiting for you.')).toBe(true)
    await panel.unmount()
  })

  it('bdd_panel_verdict_s7_through_panel', async () => {
    const panel = await renderSnapshot({ plan: { unavailable: 'missing' } })
    expect(panel.textsIn('panel-verdict')).toEqual([])
    await panel.unmount()
  })

  it('bdd_panel_verdict_s8_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planOf(), requests: unreadableRequestsOf(2) })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.endsWith('2 decisions are waiting for you.')).toBe(true)
    expect(verdict).not.toContain('oldest')
    await panel.unmount()
  })

  it.each([
    [1, 12, '1 decision is waiting for you, the oldest for 12 min.'],
    [4, 68, '4 decisions are waiting for you, the oldest for 68 min.'],
  ])('bdd_panel_verdict_s2_through_panel', async (count, wait, expected) => {
    const panel = await renderSnapshot({ plan: planOf(), requests: requestsOf(count, wait) })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.endsWith(expected)).toBe(true)
    await panel.unmount()
  })

  it('bdd_panel_verdict_s3_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.endsWith('nothing is waiting for you.')).toBe(true)
    await panel.unmount()
  })
})
