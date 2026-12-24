import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { renderPanel as renderPanelWithHost } from './testing/render-panel'

const emptyActiveIssuesReply = {
  kind: 'active-issues',
  scope: 'current-project',
  entries: [],
  omittedActiveIssues: 0,
  attentionRefresh: 'poll',
} as const

const emptyRunningAgentsReply = { kind: 'running-agents', choices: [] } as const

const renderPanel: typeof renderPanelWithHost = (invoke, options = {}) =>
  renderPanelWithHost(
    async (method, input) => {
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      if (method === 'get-running-agents') return emptyRunningAgentsReply
      return invoke(method, input)
    },
    options,
  )

const step = (id: string, title: string, status = 'todo', timeSpent: { milliseconds: number; label: string } | null = null) => ({
  id,
  title,
  role: 'dev-a',
  status,
  origin: 'planned',
  timeSpent,
  decisions: [],
  omittedDecisions: 0,
  facts: [],
  omittedFacts: 0,
  ranTool: false,
})

const queued = (id: string, text: string, waitingTime: { milliseconds: number; label: string } | null = null) => ({
  id,
  step: 's4',
  role: 'dev-a',
  type: 'question',
  text,
  options: [],
  blocking: true,
  waitingTime,
  origin: 'request',
})

const snapshotReply = (overrides: Record<string, unknown> = {}) => ({
  kind: 'snapshot',
  snapshot: {
    issue: '#42',
    title: 'Add login',
    steps: [step('s1', 'Write tests'), step('s2', 'Implement'), step('s3', 'Open PR')],
    currentStepId: null,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    errors: [],
    ...overrides,
  },
})

const activeReply = (
  workspaceId: string,
  issue: string,
  title: string,
  attention: 'progressing' | 'waiting_on_you' | 'looping' | 'unknown' = 'progressing',
  attentionRefresh: 'poll' | 'push' = 'poll',
) => ({
  kind: 'active-issues' as const,
  scope: 'current-project' as const,
  entries: [{ workspaceId, snapshot: snapshotReply({ issue, title }).snapshot, attention }],
  omittedActiveIssues: 0,
  attentionRefresh,
})

describe('AgentFlowPanel', () => {
  it('shows the issue title and the steps in the order the snapshot gives', async () => {
    const calls: { method: string; input: unknown }[] = []
    const invoke = async (method: string, input: unknown) => {
      calls.push({ method, input })
      return snapshotReply()
    }

    const panel = await renderPanel(invoke, { workspaceId: 'w7' })

    expect(calls).toEqual([{ method: 'get-snapshot', input: { workspaceId: 'w7' } }])
    const texts = panel.texts()
    expect(texts).toContain('Add login')
    expect(texts).toContain('#42')
    const positions = ['Write tests', 'Implement', 'Open PR'].map((title) => texts.findIndex((text) => text.includes(title)))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    await panel.unmount()
  })

  it('renders steps as given, without sorting them by id or status', async () => {
    const steps = [step('s9', 'Zeta', 'done'), step('s1', 'Alpha', 'todo')]
    const panel = await renderPanel(async () => snapshotReply({ steps }))

    const texts = panel.texts()
    expect(texts.findIndex((text) => text.includes('Zeta'))).toBeLessThan(texts.findIndex((text) => text.includes('Alpha')))
    await panel.unmount()
  })
})

describe('AgentFlowPanel issue header', () => {
  it('header_shows_issue_and_worktree_branch_on_wide_and_compact', async () => {
    for (const compact of [false, true]) {
      const panel = await renderPanel(
        async () => snapshotReply({ issue: '#142', title: 'Magic link', worktreeBranch: 'feat/magic-link' }),
        { compact },
      )

      expect(panel.texts()).toContain('#142 · worktree feat/magic-link')
      expect(panel.texts()).toContain('Magic link')
      await panel.unmount()
    }
  })

  it('header_shows_issue_only_when_branch_is_null', async () => {
    const panel = await renderPanel(
      async () => snapshotReply({ issue: '#142', title: 'Magic link', worktreeBranch: null, errors: [] }),
    )

    expect(panel.texts()).toContain('#142')
    expect(panel.texts().some((text) => text.includes('worktree'))).toBe(false)
    expect(panel.texts()).not.toContain('Snapshot errors')
    await panel.unmount()
  })

  it('header_shows_bounded_branch_with_issue_and_title_readable', async () => {
    const hostile = `${'x'.repeat(300)}\u0007\u202e`
    const panel = await renderPanel(
      async () => snapshotReply({ issue: '#142', title: 'Magic link', worktreeBranch: hostile }),
    )

    const texts = panel.texts()
    const header = texts.find((text) => text.startsWith('#142')) ?? ''
    const branch = header.slice('#142 · worktree '.length)
    expect(Array.from(branch)).toHaveLength(200)
    expect(branch).toBe(`${'x'.repeat(199)}\u2026`)
    expect(header).not.toContain('\u0007')
    expect(header).not.toContain('\u202e')
    expect(texts).toContain('Magic link')
    await panel.unmount()
  })
})

const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('AgentFlowPanel polling', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('polls again every 2 seconds and shows the new snapshot without reopening', async () => {
    let title = 'First'
    const invoke = vi.fn(async () => snapshotReply({ title }))
    const panel = await renderPanel(invoke)
    expect(panel.texts()).toContain('First')

    title = 'Second'
    await settle(1_999)
    expect(invoke).toHaveBeenCalledTimes(1)
    await settle(1)
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(panel.texts()).toContain('Second')

    await settle(2_000)
    expect(invoke).toHaveBeenCalledTimes(3)
    await panel.unmount()
  })

  it('does not start a second call while the previous one is pending', async () => {
    let release!: (reply: unknown) => void
    const invoke = vi.fn(() => new Promise((resolve) => (release = resolve)))
    const panel = await renderPanel(invoke)

    await settle(10_000)
    expect(invoke).toHaveBeenCalledTimes(1)

    await act(async () => {
      release(snapshotReply())
    })
    await settle(2_000)
    expect(invoke).toHaveBeenCalledTimes(2)
    await panel.unmount()
  })

  it('stops polling on unmount', async () => {
    const invoke = vi.fn(async () => snapshotReply())
    const panel = await renderPanel(invoke)
    await panel.unmount()

    await settle(10_000)
    expect(invoke).toHaveBeenCalledTimes(1)
  })

  it('ignores a late reply after unmount', async () => {
    let release!: (reply: unknown) => void
    const invoke = vi.fn(() => new Promise((resolve) => (release = resolve)))
    const panel = await renderPanel(invoke)
    await panel.unmount()

    await act(async () => {
      release(snapshotReply())
    })
    await settle(10_000)
    expect(invoke).toHaveBeenCalledTimes(1)
  })

  it('restarts for the new workspace when workspaceId changes', async () => {
    const invoke = vi.fn(async (_method: string, input: unknown) =>
      snapshotReply({ title: (input as { workspaceId: string }).workspaceId }),
    )
    const panel = await renderPanel(invoke, { workspaceId: 'w1' })
    expect(panel.texts()).toContain('w1')

    await panel.update('w2')
    expect(invoke).toHaveBeenLastCalledWith('get-snapshot', { workspaceId: 'w2' })
    expect(panel.texts()).toContain('w2')

    await settle(2_000)
    expect(invoke).toHaveBeenCalledTimes(3)
    expect(invoke).toHaveBeenLastCalledWith('get-snapshot', { workspaceId: 'w2' })
    await panel.unmount()
  })
})

describe('AgentFlowPanel states', () => {
  it('lists each snapshot error with its file, location, field and message', async () => {
    const errors = [
      { file: 'plan.json', location: 's4', field: 'status', message: 'unknown status' },
      { file: 'plan.json', location: 3, field: null, message: 'bad step' },
      { file: 'plan.json', location: null, field: null, message: 'malformed' },
    ]
    const panel = await renderPanel(async () => snapshotReply({ errors }))

    const texts = panel.texts()
    expect(texts).toContain('Snapshot errors')
    expect(texts).toContain('plan.json · s4 · status · unknown status')
    expect(texts).toContain('plan.json · 3 · bad step')
    expect(texts).toContain('plan.json · malformed')
    await panel.unmount()
  })

  it('does not show the errors heading when the snapshot has no error', async () => {
    const panel = await renderPanel(async () => snapshotReply())
    expect(panel.texts()).not.toContain('Snapshot errors')
    await panel.unmount()
  })

  it('panel_plan_less_detail_shows_no_steps_and_no_snapshot_error_block', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ issue: null, title: null, steps: [], errors: [] }),
    )

    expect(panel.texts()).toContain('No steps yet.')
    expect(panel.texts()).not.toContain('Snapshot errors')
    await panel.unmount()
  })

  it('shows the fix guidance and the errors, without the empty-plan copy, when a plan is rejected', async () => {
    const errors = [{ file: 'plan.json', location: null, field: null, message: 'malformed' }]
    const panel = await renderPanel(async () =>
      snapshotReply({ issue: null, title: null, steps: [], errors }),
    )

    const texts = panel.texts()
    expect(texts).not.toContain('No steps yet.')
    expect(texts.slice(1)).toEqual(['Snapshot errors', 'Fix .agent-flow/plan.json: correct what each line below names.', 'plan.json · malformed'])
    expect(texts).not.toContain('#42')
    await panel.unmount()
  })

  it('shows the loading copy until the first reply', async () => {
    const panel = await renderPanel(() => new Promise(() => {}))
    expect(panel.texts()).toEqual(['No active issues.', 'Loading the plan…'])
    await panel.unmount()
  })

  it('shows the refusal copy for a workspace the host does not know', async () => {
    const panel = await renderPanel(async () => ({ kind: 'refused', reason: 'unknown-worktree' }))
    expect(panel.texts()).toEqual(['No active issues.', 'Agent Flow cannot read this workspace.'])
    await panel.unmount()
  })

  describe('with a failing transport', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('shows fixed copy, not the error text, when the call rejects, then recovers on the next poll', async () => {
      let failing = true
      const invoke = vi.fn(async () => {
        if (failing) throw new Error('secret transport detail')
        return snapshotReply()
      })
      const panel = await renderPanel(invoke)
      expect(panel.texts()).toEqual(['No active issues.', 'The Agent Flow server did not answer. Retrying.'])

      failing = false
      await settle(2_000)
      expect(panel.texts()).toContain('Add login')
      await panel.unmount()
    })

    it('treats a reply that fails the contract as unreachable and keeps polling', async () => {
      const invoke = vi.fn(async () => ({ kind: 'bogus' }))
      const panel = await renderPanel(invoke)
      expect(panel.texts()).toEqual(['No active issues.', 'The Agent Flow server did not answer. Retrying.'])

      await settle(2_000)
      expect(invoke).toHaveBeenCalledTimes(2)
      await panel.unmount()
    })

    it('keeps the last good plan on screen with a Retrying banner when a later poll fails, until one succeeds', async () => {
      let failing = false
      const invoke = vi.fn(async () => {
        if (failing) throw new Error('down')
        return snapshotReply()
      })
      const panel = await renderPanel(invoke)
      const shown = panel.texts()
      expect(shown).toContain('Add login')

      failing = true
      await settle(2_000)
      expect(panel.texts()).toContain('The Agent Flow server did not answer. Retrying.')
      expect(panel.texts().filter((text) => !text.includes('Retrying'))).toEqual(shown)

      failing = false
      await settle(2_000)
      expect(panel.texts()).toEqual(shown)
      await panel.unmount()
    })

    it('never shows the previous workspace snapshot when the first poll of a new one fails', async () => {
      const invoke = vi.fn(async (_method: string, input: unknown) => {
        if ((input as { workspaceId: string }).workspaceId === 'w2') throw new Error('down')
        return snapshotReply()
      })
      const panel = await renderPanel(invoke, { workspaceId: 'w1' })
      expect(panel.texts()).toContain('Add login')

      await panel.update('w2')
      expect(panel.texts()).toEqual(['No active issues.', 'The Agent Flow server did not answer. Retrying.'])
      await panel.unmount()
    })
  })
})

describe('AgentFlowPanel agent text', () => {
  it('shows every agent-originated string as safe, bounded plain text', async () => {
    const hostile = '\u202eevil\u0007'
    const long = 'y'.repeat(300)
    const panel = await renderPanel(async () =>
      snapshotReply({
        issue: `#${hostile}`,
        title: `T${hostile}`,
        steps: [step('s1', `S${hostile}`), step('s2', long)],
        errors: [{ file: `f${hostile}`, location: `l${hostile}`, field: `d${hostile}`, message: `m${hostile}` }],
        queue: [
          { ...queued('r-1', `q${hostile}`, { milliseconds: 0, label: `w${hostile}` }), type: `t${hostile}`, step: `p${hostile}` },
          queued('r-2', long),
        ],
      }),
    )

    const texts = panel.texts()
    expect(texts).toContain('Request: qevil')
    expect(texts).toContain('tevil · dev-a · pevil')
    expect(texts).toContain('wevil')
    expect(texts).toContain(`Request: ${'y'.repeat(199)}…`)
    expect(texts).toContain('#evil')
    expect(texts).toContain('Tevil')
    expect(texts).toContain('Sevil')
    expect(texts).toContain(`${'y'.repeat(199)}…`)
    expect(texts).toContain('fevil · levil · devil · mevil')
    await panel.unmount()
  })

  it('expanded_hostile_stripped_others_bounded', async () => {
    const long = `\u202e${'y'.repeat(300)}\u0007`
    const panel = await renderPanel(async () => snapshotReply({ queue: [queued('r-1', long), queued('r-2', long)] }))

    await panel.press('Show more')

    const texts = panel.texts()
    expect(texts).toContain(`Request: ${'y'.repeat(300)}`)
    expect(texts).toContain(`Request: ${'y'.repeat(199)}…`)
    expect(texts.filter((text) => text === 'Show less')).toHaveLength(1)
    expect(panel.pressablePropsOf('Show less').accessibilityState).toEqual({ expanded: true })

    await panel.press('Show less')

    expect(panel.texts()).not.toContain(`Request: ${'y'.repeat(300)}`)
    expect(panel.texts().filter((text) => text === 'Show more')).toHaveLength(2)
    await panel.unmount()
  })

  it('offers no toggle for text that only loses control characters', async () => {
    const panel = await renderPanel(async () => snapshotReply({ queue: [queued('r-1', `\u202e${'y'.repeat(200)}\u0007`)] }))

    expect(panel.texts()).toContain(`Request: ${'y'.repeat(200)}`)
    expect(panel.texts()).not.toContain('Show more')
    await panel.unmount()
  })

  it('bounds the error row once, as a whole', async () => {
    const errors = [{ file: 'f'.repeat(150), location: null, field: null, message: 'm'.repeat(150) }]
    const panel = await renderPanel(async () => snapshotReply({ errors }))

    const row = panel.texts().find((text) => text.startsWith('ffff'))
    expect(Array.from(row ?? '')).toHaveLength(200)
    await panel.unmount()
  })
})

describe('AgentFlowPanel theme and layout', () => {
  it('colours every text from the theme and the surface from surface0', async () => {
    const errors = [{ file: 'f', location: null, field: null, message: 'bad' }]
    const panel = await renderPanel(async () => snapshotReply({ errors }))

    for (const content of ['#42', 'Add login', 'Write tests', 'Upcoming']) {
      expect(panel.styleOf(content)?.color).toBe('#fff')
    }
    expect(panel.styleOf('Snapshot errors')?.color).toBe('#f00')
    expect(panel.styleOf('f · bad')).toEqual({ color: '#f00' })
    expect(panel.surface()).toBe('#000')
    await panel.unmount()
  })

  it('colours the empty-plan copy from the foreground and the notices from foregroundMuted', async () => {
    const empty = await renderPanel(async () => snapshotReply({ steps: [] }))
    expect(empty.styleOf('No steps yet.')?.color).toBe('#fff')
    await empty.unmount()

    const loading = await renderPanel(() => new Promise(() => {}))
    expect(loading.styleOf('Loading the plan…')?.color).toBe('#aaa')
    await loading.unmount()
  })

  it.each([
    [true, 16],
    [false, 24],
  ])('pads the panel by the layout: compact %s gives %s', async (compact, padding) => {
    const panel = await renderPanel(async () => snapshotReply(), { compact })
    expect(panel.rootPadding()).toBe(padding)
    await panel.unmount()
  })

  it('shows the loading copy again when the workspace changes while the new reply is pending', async () => {
    const invoke = vi.fn(async (_method: string, input: unknown) =>
      (input as { workspaceId: string }).workspaceId === 'w1' ? snapshotReply() : new Promise<never>(() => {}),
    )
    const panel = await renderPanel(invoke, { workspaceId: 'w1' })
    expect(panel.texts()).toContain('Add login')

    await panel.update('w2')
    expect(panel.texts()).toEqual(['No active issues.', 'Loading the plan…'])
    await panel.unmount()
  })

  it('keeps a long step title from hiding the real status', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [step('s1', 'z'.repeat(300), 'done')] }))
    expect(panel.texts().slice(-2)).toEqual([`${'z'.repeat(199)}…`, 'Done'])
    await panel.unmount()
  })
})

describe('AgentFlowPanel time spent', () => {
  const inProgress = step('s1', 'Implement', 'in_progress', { milliseconds: 38 * 60_000, label: '38 min' })

  it('shows the time label of the step in progress and marks it as current in the accent colour', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [inProgress], currentStepId: 's1' }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Step 1 · Implement', 'No decisions yet.', '#42', 'Add login', 'Implement', 'In progress', '38 min', 'Current'])
    expect(panel.styleOf('Current')?.color).toBe('#08f')
    expect(panel.styleOf('38 min')?.color).toBe('#fff')
    await panel.unmount()
  })

  it('marks no step as current when the snapshot names none', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [inProgress], currentStepId: null }))

    expect(panel.texts()).not.toContain('Current')
    await panel.unmount()
  })

  it('marks only the step the snapshot names as current', async () => {
    const steps = [step('s1', 'First', 'in_progress', { milliseconds: 0, label: '< 1 min' }), step('s2', 'Second', 'in_progress', { milliseconds: 0, label: '< 1 min' })]
    const panel = await renderPanel(async () => snapshotReply({ steps, currentStepId: 's2' }))

    const texts = panel.texts()
    expect(texts.filter((text) => text === 'Current')).toHaveLength(1)
    expect(texts.indexOf('Current')).toBeGreaterThan(texts.indexOf('Second'))
    await panel.unmount()
  })

  it('shows the total duration of a done step and no current marker', async () => {
    const done = step('s1', 'Implement', 'done', { milliseconds: 75 * 60_000, label: '1 h 15 min' })
    const panel = await renderPanel(async () => snapshotReply({ steps: [done], currentStepId: null }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', '#42', 'Add login', 'Implement', 'Done', '1 h 15 min'])
    await panel.unmount()
  })

  it('shows no time for a step that is not started', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [step('s1', 'Implement')] }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', '#42', 'Add login', 'Implement', 'Upcoming'])
    await panel.unmount()
  })

  it.each([
    [{ milliseconds: 60_000, label: '38 min' }, '38 min'],
    [{ milliseconds: 0, label: 'about 2 weeks' }, 'about 2 weeks'],
  ])('renders the label %j verbatim, whatever the milliseconds say', async (timeSpent, shown) => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [step('s1', 'Implement', 'done', timeSpent)] }))

    expect(panel.texts()).toContain(shown)
    await panel.unmount()
  })

  it('shows no estimate, budget or percentage', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [inProgress], currentStepId: 's1' }))

    expect(panel.texts().filter((text) => /estimate|budget|%/i.test(text))).toEqual([])
    await panel.unmount()
  })

  it('strips control characters from the label and bounds its length', async () => {
    const hostile = step('s1', 'Implement', 'done', { milliseconds: 0, label: `\u{202E}${'9'.repeat(300)}` })
    const panel = await renderPanel(async () => snapshotReply({ steps: [hostile] }))

    expect(panel.texts()).toContain(`${'9'.repeat(199)}…`)
    await panel.unmount()
  })
})

type DecisionOverrides = Partial<{
  title: string
  why: string
  rejected: string[]
  role: string
  model: string | null
  kind: 'decision' | 'step_event' | 'question' | 'deviation'
  confidence: string
  at: string | null
}>

const decision = (overrides: DecisionOverrides = {}) => ({
  title: 'Use zod',
  why: 'one schema for both sides',
  rejected: ['io-ts'],
  role: 'architect',
  kind: 'decision',
  confidence: 'high',
  at: null,
  ...overrides,
})

const stepWith = (id: string, title: string, decisions: ReturnType<typeof decision>[]) => ({
  ...step(id, title),
  decisions,
})

describe('AgentFlowPanel step detail', () => {
  const twoSteps = () => [
    stepWith('s1', 'Write tests', [decision({ title: 'Use vitest' }), decision({ title: 'Keep fixtures small' })]),
    stepWith('s2', 'Implement', [decision({ title: 'Use zod' })]),
  ]

  it('lists only the decisions of the pressed step', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: twoSteps() }))

    await panel.press('Write tests')

    const texts = panel.texts()
    expect(texts).toContain('Use vitest')
    expect(texts).toContain('Keep fixtures small')
    expect(texts).not.toContain('Use zod')
    await panel.unmount()
  })

  it('shows no detail before any step is pressed', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: twoSteps() }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', '#42', 'Add login', 'Write tests', 'Upcoming', 'Implement', 'Upcoming'])
    await panel.unmount()
  })

  it('shows title, why, rejected options, role and confidence right under the pressed step', async () => {
    const full = decision({
      title: 'Use zod',
      why: 'one schema for both sides',
      rejected: ['io-ts', 'yup'],
      role: 'architect',
      confidence: 'medium',
    })
    const steps = [stepWith('s1', 'Design', [full]), stepWith('s2', 'Implement', [])]
    const panel = await renderPanel(async () => snapshotReply({ steps }), { compact: true })

    await panel.press('Design')

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Nothing to decide.',
      '#42',
      'Add login',
      'Design',
      'Upcoming',
      'Step 1 · Design',
      'Use zod',
      'Why: one schema for both sides',
      'Rejected: io-ts · yup',
      'Decision',
      'architect',
      'Confidence: medium',
      'Implement',
      'Upcoming',
    ])
    await panel.unmount()
  })

  it.each([
    ['decision', 'Decision'],
    ['step_event', 'Step'],
    ['question', 'Question'],
    ['deviation', 'Deviation'],
  ] as const)('shows_the_tag_label_of_each_kind', async (kind, label) => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ kind })])] }))

    await panel.press('Design')

    expect(panel.texts()).toContain(label)
    await panel.unmount()
  })

  it('draws_the_four_kind_tags_with_pairwise_different_styles', async () => {
    const kinds = ['decision', 'step_event', 'question', 'deviation'] as const
    const labels = ['Decision', 'Step', 'Question', 'Deviation'] as const
    const entries = kinds.map((kind) => decision({ kind, title: kind }))
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWith('s1', 'Design', entries)] }))

    await panel.press('Design')

    const styles = labels.map((label) => panel.textPropsOf(label).style)
    for (const [index, style] of styles.entries()) {
      for (const other of styles.slice(index + 1)) expect(style).not.toEqual(other)
    }
    await panel.unmount()
  })

  it('shows_the_role_text_right_after_the_kind_tag', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ kind: 'question', role: 'dev-a' })])] }),
    )

    await panel.press('Design')

    const texts = panel.texts()
    const tagAt = texts.indexOf('Question')
    expect(tagAt).toBeGreaterThan(-1)
    expect(texts[tagAt + 1]).toBe('dev-a')
    await panel.unmount()
  })

  it('shows_the_model_text_after_the_role', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ role: 'dev-a', model: 'sonnet' })])] }),
    )

    await panel.press('Design')

    const texts = panel.texts()
    const roleAt = texts.indexOf('dev-a')
    expect(roleAt).toBeGreaterThan(-1)
    expect(texts[roleAt + 1]).toBe('sonnet')
    await panel.unmount()
  })

  it('renders_no_model_text_and_no_placeholder_for_null', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ role: 'dev-a', model: null })])] }),
    )

    await panel.press('Design')

    const texts = panel.texts()
    const roleAt = texts.indexOf('dev-a')
    expect(roleAt).toBeGreaterThan(-1)
    expect(texts[roleAt + 1]).toBe('Confidence: high')
    expect(texts).not.toContain('null')
    expect(texts).not.toContain('')
    await panel.unmount()
  })

  it('shows_the_time_before_the_kind_tag', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ at: '14:01', kind: 'question', role: 'dev-a' })])] }),
    )

    await panel.press('Design')

    const texts = panel.texts()
    const timeAt = texts.indexOf('14:01')
    const tagAt = texts.indexOf('Question')
    expect(timeAt).toBeGreaterThan(-1)
    expect(tagAt).toBe(timeAt + 1)
    await panel.unmount()
  })

  it('renders_no_time_text_when_at_is_null', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ at: null, kind: 'question' })])] }),
    )

    await panel.press('Design')

    const texts = panel.texts()
    expect(texts).toContain('Use zod')
    expect(texts.indexOf('Question')).toBeGreaterThan(texts.indexOf('Use zod'))
    expect(texts.some((text) => /^\d{2}:\d{2}$/.test(text) || text === 'null')).toBe(false)
    await panel.unmount()
  })

  it('omits the rejected line when no option was rejected', async () => {
    const steps = [stepWith('s1', 'Design', [decision({ rejected: [] })])]
    const panel = await renderPanel(async () => snapshotReply({ steps }))

    await panel.press('Design')

    expect(panel.texts().filter((text) => text.startsWith('Rejected'))).toEqual([])
    await panel.unmount()
  })

  it('lists every decision of the step in the order given', async () => {
    const steps = [stepWith('s1', 'Design', [decision({ title: 'Second thought' }), decision({ title: 'First thought' })])]
    const panel = await renderPanel(async () => snapshotReply({ steps }))

    await panel.press('Design')

    const texts = panel.texts()
    expect(texts.indexOf('Second thought')).toBeGreaterThan(-1)
    expect(texts.indexOf('Second thought')).toBeLessThan(texts.indexOf('First thought'))
    await panel.unmount()
  })

  it('states that no decision was logged for a pressed step without decisions', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: twoSteps().concat(stepWith('s3', 'Open PR', [])) }))

    await panel.press('Open PR')

    const texts = panel.texts()
    expect(texts).toContain('No decisions yet.')
    expect(texts).not.toContain('Use vitest')
    await panel.unmount()
  })

  it('shows one marker with the count of omitted decisions under the listed ones', async () => {
    const capped = { ...stepWith('s1', 'Design', [decision({ title: 'Use zod' })]), omittedDecisions: 7 }
    const panel = await renderPanel(async () => snapshotReply({ steps: [capped] }))

    await panel.press('Design')

    const texts = panel.texts()
    expect(texts.filter((text) => text.startsWith('Decisions not shown'))).toEqual(['Decisions not shown: 7'])
    expect(texts.indexOf('Decisions not shown: 7')).toBeGreaterThan(texts.indexOf('Use zod'))
    await panel.unmount()
  })

  it('shows no omitted-decisions marker when none were omitted', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: twoSteps() }))

    await panel.press('Write tests')

    expect(panel.texts().some((text) => text.startsWith('Decisions not shown'))).toBe(false)
    await panel.unmount()
  })

  it('does not state that no decision was logged for a step that has some', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: twoSteps() }))

    await panel.press('Write tests')

    expect(panel.texts()).not.toContain('No decisions yet.')
    await panel.unmount()
  })

  it('shows the decisions of the last pressed step only', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: twoSteps() }))

    await panel.press('Write tests')
    await panel.press('Implement')

    const texts = panel.texts()
    expect(texts).toContain('Use zod')
    expect(texts).not.toContain('Use vitest')
    await panel.unmount()
  })

  it.each(['Design', 'Upcoming', '38 min', 'Current', 'Agent: dev-a', 'running'])('selects the step when its row part "%s" is pressed', async (part) => {
    const row = { ...stepWith('s1', 'Design', [decision()]), timeSpent: { milliseconds: 0, label: '38 min' } }
    const currentAgent = { role: 'dev-a', state: 'running' }
    // Compact: a wide screen opens the current step before any press.
    const panel = await renderPanel(async () => snapshotReply({ steps: [row], currentStepId: 's1', currentAgent }), { compact: true })

    await panel.press(part)

    expect(panel.texts()).toContain('Use zod')
    await panel.unmount()
  })

  it('strips control characters and bounds title, why, role and the joined rejected options', async () => {
    const hostile = decision({
      title: `\u{202E}${'t'.repeat(300)}`,
      why: `\u{202E}${'w'.repeat(300)}`,
      rejected: ['a'.repeat(150), `\u{202E}${'b'.repeat(150)}`],
      role: `\u{202E}${'r'.repeat(300)}`,
    })
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWith('s1', 'Design', [hostile])] }))

    await panel.press('Design')

    const texts = panel.texts()
    expect(texts).toContain(`${'t'.repeat(199)}…`)
    expect(texts).toContain(`Why: ${'w'.repeat(199)}…`)
    expect(texts).toContain(`Rejected: ${'a'.repeat(150)} · ${'b'.repeat(46)}…`)
    expect(texts).toContain(`${'r'.repeat(199)}…`)
    expect(texts).toContain('Confidence: high')
    await panel.unmount()
  })

  it('draws every detail line in the foreground colour', async () => {
    const steps = [stepWith('s1', 'Design', [decision()]), stepWith('s2', 'Open PR', [])]
    const panel = await renderPanel(async () => snapshotReply({ steps }))

    await panel.press('Design')
    await panel.press('Open PR')

    expect(panel.styleOf('No decisions yet.')?.color).toBe('#fff')
    await panel.press('Design')
    for (const line of ['Use zod', 'Why: one schema for both sides', 'Rejected: io-ts', 'architect', 'Confidence: high']) {
      expect(panel.styleOf(line)?.color).toBe('#fff')
    }
    expect(panel.styleOf('Decision')?.color).toBe('#fff')
    await panel.unmount()
  })

  describe('across polls and workspaces', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('keeps the selection and shows the decisions of the next snapshot', async () => {
      let title = 'Use vitest'
      const invoke = vi.fn(async () => snapshotReply({ steps: [stepWith('s1', 'Design', [decision({ title })])] }))
      const panel = await renderPanel(invoke)
      await panel.press('Design')
      expect(panel.texts()).toContain('Use vitest')

      title = 'Use jest'
      await settle(2_000)

      expect(invoke).toHaveBeenCalledTimes(2)
      expect(panel.texts()).toContain('Use jest')
      expect(panel.texts()).not.toContain('Use vitest')
      await panel.unmount()
    })

    it('forgets the selection when the workspace changes', async () => {
      const invoke = vi.fn(async () => snapshotReply({ steps: [stepWith('s1', 'Design', [decision()])] }))
      const panel = await renderPanel(invoke, { workspaceId: 'w1' })
      await panel.press('Design')
      expect(panel.texts()).toContain('Use zod')

      await panel.update('w2')

      expect(panel.texts()).not.toContain('Use zod')
      expect(panel.texts()).toContain('Design')
      await panel.unmount()
    })
  })
})

const fact = (origin: 'verified' | 'declared', source: string, label: string) => ({ origin, source, label })

const stepWithFacts = (id: string, title: string, facts: ReturnType<typeof fact>[]) => ({
  ...step(id, title),
  facts,
})

describe('AgentFlowPanel step facts', () => {
  const testsPassing = fact('verified', 'vitest', '3 of 5 passing')
  const almostDone = fact('declared', 'decisions.jsonl', 'scenario 4 is almost done')

  it('lists each fact with its badge, its label and its source right after the decisions', async () => {
    const decided = { ...stepWith('s1', 'Design', [decision()]), facts: [testsPassing, almostDone] }
    const panel = await renderPanel(async () => snapshotReply({ steps: [decided] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Nothing to decide.',
      'Step 1 · Design',
      'Use zod',
      'Why: one schema for both sides',
      'Rejected: io-ts',
      'Decision',
      'architect',
      'Confidence: high',
      'Verified',
      '3 of 5 passing',
      'Source: vitest',
      'Declared',
      'scenario 4 is almost done',
      'Source: decisions.jsonl',
      '#42',
      'Add login',
      'Design',
      'Upcoming',
    ])
    await panel.unmount()
  })

  it('step_detail_shows_the_age_as_its_own_text_after_the_source', async () => {
    const aged = { ...fact('verified', 'vitest', 'tests: 2/7 PASS'), age: '2 min ago' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWithFacts('s1', 'Design', [aged, almostDone])] }))

    await panel.press('Design')

    const texts = panel.texts()
    const start = texts.indexOf('Verified')
    expect(texts.slice(start, start + 7)).toEqual([
      'Verified',
      'tests: 2/7 PASS',
      'Source: vitest',
      '2 min ago',
      'Declared',
      'scenario 4 is almost done',
      'Source: decisions.jsonl',
    ])
    expect(panel.styleOf('2 min ago')?.color).toBe('#fff')
    await panel.unmount()
  })

  it('step_detail_shows_contradicted_badge_label_and_source', async () => {
    const label = 'Marked done, but the latest run failed: 3 of 5 passed'
    const completed = {
      ...step('s1', 'Design', 'done'),
      ranTool: true,
      facts: [
        { origin: 'verified', source: 'vitest', label: '3 of 5 passed' },
        { origin: 'contradicted', source: 'vitest', label },
      ],
    }
    const panel = await renderPanel(async () => snapshotReply({ steps: [completed] }))

    await panel.press('Design')

    const texts = panel.texts()
    const start = texts.indexOf('Contradicted')
    expect(texts.slice(start, start + 7)).toEqual([
      'Contradicted',
      label,
      'Source: vitest',
      'No decisions yet.',
      'Verified',
      '3 of 5 passed',
      'Source: vitest',
    ])
    await panel.unmount()
  })

  it('keeps the order of the snapshot rather than putting verified facts first', async () => {
    const steps = [stepWithFacts('s1', 'Design', [almostDone, testsPassing])]
    const panel = await renderPanel(async () => snapshotReply({ steps }))

    await panel.press('Design')

    expect(panel.texts().filter((text) => text === 'Verified' || text === 'Declared')).toEqual(['Declared', 'Verified'])
    await panel.unmount()
  })

  it('shows no badge, no source line and no placeholder for a step without facts', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWithFacts('s1', 'Design', [])] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Step 1 · Design', 'No decisions yet.', '#42', 'Add login', 'Design', 'Upcoming'])
    await panel.unmount()
  })

  it('says when a completed step ran no test or mutation tool and shows no Verified badge', async () => {
    const completedWithoutTool = { ...stepWithFacts('s1', 'Design', []), status: 'done' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [completedWithoutTool] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Nothing to decide.',
      'Step 1 · Design',
      'No decisions yet.',
      'No test or mutation tool ran in this step, so it has no verified fact.',
      '#42',
      'Add login',
      'Design',
      'Done',
    ])
    await panel.unmount()
  })

  it('lists declared facts before the no-tool copy and shows no Verified badge', async () => {
    const completedWithoutTool = { ...stepWithFacts('s1', 'Design', [almostDone]), status: 'done', ranTool: false }
    const panel = await renderPanel(async () => snapshotReply({ steps: [completedWithoutTool] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Nothing to decide.',
      'Step 1 · Design',
      'No decisions yet.',
      'Declared',
      'scenario 4 is almost done',
      'Source: decisions.jsonl',
      'No test or mutation tool ran in this step, so it has no verified fact.',
      '#42',
      'Add login',
      'Design',
      'Done',
    ])
    await panel.unmount()
  })

  it.each([
    ['todo', 'Upcoming'],
    ['in_progress', 'In progress'],
  ])('says nothing about tools for a %s step that ran none', async (status, expected) => {
    const runningWithoutTool = { ...stepWithFacts('s1', 'Design', []), status, ranTool: false }
    const panel = await renderPanel(async () => snapshotReply({ steps: [runningWithoutTool] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Step 1 · Design', 'No decisions yet.', '#42', 'Add login', 'Design', expected])
    await panel.unmount()
  })

  it('says nothing about tools for a completed step with no facts that ran one', async () => {
    const completedWithTool = { ...stepWithFacts('s1', 'Design', []), status: 'done', ranTool: true }
    const panel = await renderPanel(async () => snapshotReply({ steps: [completedWithTool] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Step 1 · Design', 'No decisions yet.', '#42', 'Add login', 'Design', 'Done'])
    await panel.unmount()
  })

  it('lists a verified fact without no-tool copy for a completed step that ran one', async () => {
    const completedWithTool = { ...stepWithFacts('s1', 'Design', [testsPassing]), status: 'done', ranTool: true }
    const panel = await renderPanel(async () => snapshotReply({ steps: [completedWithTool] }))

    await panel.press('Design')

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Nothing to decide.',
      'Step 1 · Design',
      'No decisions yet.',
      'Verified',
      '3 of 5 passing',
      'Source: vitest',
      '#42',
      'Add login',
      'Design',
      'Done · verified',
    ])
    await panel.unmount()
  })

  it('shows the facts of the pressed step only', async () => {
    const steps = [stepWithFacts('s1', 'Design', [testsPassing]), stepWithFacts('s2', 'Implement', [almostDone])]
    const panel = await renderPanel(async () => snapshotReply({ steps }))

    await panel.press('Implement')

    const texts = panel.texts()
    expect(texts).toContain('scenario 4 is almost done')
    expect(texts).not.toContain('3 of 5 passing')
    await panel.unmount()
  })

  it('strips control characters and bounds the label and the source', async () => {
    const hostile = fact('declared', `\u{202E}${'s'.repeat(300)}`, `\u{202E}${'l'.repeat(300)}`)
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWithFacts('s1', 'Design', [hostile])] }))

    await panel.press('Design')

    const texts = panel.texts()
    expect(texts).toContain(`${'l'.repeat(199)}…`)
    expect(texts).toContain(`Source: ${'s'.repeat(199)}…`)
    await panel.unmount()
  })

  it('draws every fact line in the foreground colour', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [stepWithFacts('s1', 'Design', [testsPassing])] }))

    await panel.press('Design')

    for (const line of ['Verified', '3 of 5 passing', 'Source: vitest']) {
      expect(panel.styleOf(line)?.color).toBe('#fff')
    }
    await panel.unmount()
  })
})

describe('AgentFlowPanel to decide queue', () => {
  const waiting = { milliseconds: 38 * 60_000, label: '38 min' }

  it('badge_shows_3_in_amber', async () => {
    const queue = [queued('r-1', 'First'), queued('r-2', 'Second'), queued('r-3', 'Third')]
    const panel = await renderPanel(async () => snapshotReply({ queue, pendingTotal: 3 }))

    expect(panel.textsIn('to-decide').slice(0, 2)).toEqual(['To decide', '3 pending'])
    expect(panel.textPropsOf('3 pending').style).toMatchObject({ backgroundColor: '#fa0', color: '#000' })
    await panel.unmount()
  })

  it('badge_counts_omitted_and_notice_still_ends_section', async () => {
    const queue = Array.from({ length: 50 }, (_, index) => queued(`r-${index + 1}`, `Request ${index + 1}`))
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue, omittedRequests: 1, pendingTotal: 51 }))

    const section = panel.textsIn('to-decide')
    expect(section.slice(0, 2)).toEqual(['To decide', '51 pending'])
    expect(section.at(-1)).toBe('Requests not shown: 1')
    await panel.unmount()
  })

  it('badge_shows_0_muted', async () => {
    const panel = await renderPanel(async () => snapshotReply({ pendingTotal: 0 }))

    expect(panel.textsIn('to-decide').slice(0, 2)).toEqual(['To decide', '0 pending'])
    expect(panel.textPropsOf('0 pending').style).toMatchObject({ backgroundColor: '#333', color: '#aaa' })
    await panel.unmount()
  })

  it('badge_drops_after_answer_on_next_poll', async () => {
    vi.useFakeTimers()
    try {
      let answered = false
      const first = queued('r-1', 'First')
      const second = queued('r-2', 'Second')
      const panel = await renderPanel(async () =>
        snapshotReply({ queue: answered ? [second] : [first, second], pendingTotal: answered ? 1 : 2 }),
      )

      expect(panel.textsIn('to-decide').slice(0, 2)).toEqual(['To decide', '2 pending'])
      answered = true
      await settle(2_000)
      expect(panel.textsIn('to-decide').slice(0, 2)).toEqual(['To decide', '1 pending'])
      await panel.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('badge_keeps_snapshot_order', async () => {
    const queue = [queued('r-b', 'Request r-b'), queued('r-a', 'Request r-a')]
    const panel = await renderPanel(async () => snapshotReply({ queue, pendingTotal: 2 }))

    const section = panel.textsIn('to-decide')
    expect(section.slice(0, 2)).toEqual(['To decide', '2 pending'])
    expect(section.indexOf('Request: Request r-b')).toBeLessThan(section.indexOf('Request: Request r-a'))
    await panel.unmount()
  })

  it('step_shows_2_to_decide_and_other_step_no_pill', async () => {
    const steps = [{ ...step('s4', 'Implement'), pendingCount: 2 }, step('s3', 'Open PR')]
    const panel = await renderPanel(async () => snapshotReply({ steps, pendingTotal: 2 }))

    const pills = panel.textsIn('plan-steps-row').filter((text) => text.endsWith(' to decide'))
    expect(pills).toEqual(['2 to decide'])
    await panel.unmount()
  })

  it('issue_level_request_badge_1_no_pill', async () => {
    const item = { ...queued('r-1', 'daemon/src/main.ts'), step: null, type: 'out_of_scope', origin: 'detected' }
    const panel = await renderPanel(async () => snapshotReply({ queue: [item], pendingTotal: 1 }))

    expect(panel.textsIn('to-decide').slice(0, 2)).toEqual(['To decide', '1 pending'])
    expect(panel.textsIn('plan-steps-row').filter((text) => text.endsWith(' to decide'))).toEqual([])
    await panel.unmount()
  })

  it('pill_drops_to_1_after_answer_on_next_poll', async () => {
    vi.useFakeTimers()
    try {
      let answered = false
      const first = queued('r-1', 'First')
      const second = queued('r-2', 'Second')
      const steps = () => [{ ...step('s4', 'Implement'), pendingCount: answered ? 1 : 2 }, step('s3', 'Open PR')]
      const panel = await renderPanel(async () =>
        snapshotReply({ steps: steps(), queue: answered ? [second] : [first, second], pendingTotal: answered ? 1 : 2 }),
      )
      const pillsOf = () => panel.textsIn('plan-steps-row').filter((text) => text.endsWith(' to decide'))

      expect(pillsOf()).toEqual(['2 to decide'])
      answered = true
      await settle(2_000)
      expect(pillsOf()).toEqual(['1 to decide'])
      await panel.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    { type: 'question', label: 'Question' },
    { type: 'out_of_spec', label: 'Out of spec' },
    { type: 'out_of_scope', label: 'Out of scope' },
    { type: 'added_step', label: 'Added step' },
  ])('card_shows_fixed_label_for_each_request_type', async ({ type, label }) => {
    const item = { ...queued('r-1', 'Pending request'), type, step: 's1', stepTitle: 'Spec' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [step('s1', 'Spec')], queue: [item] }))

    expect(panel.textsIn('to-decide')).toContain(`${label} · dev-a · Spec`)
    await panel.unmount()
  })

  it('card_shows_issue_level_for_item_with_no_step', async () => {
    const item = { ...queued('r-1', 'Pending request'), type: 'out_of_spec', step: null }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [item] }))

    expect(panel.textsIn('to-decide')).toContain('Out of spec · dev-a · Issue-level')
    await panel.unmount()
  })

  it('card_keeps_step_id_when_step_has_no_title', async () => {
    const item = { ...queued('r-1', 'Pending request'), type: 'question', step: 'x9' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [item] }))

    expect(panel.textsIn('to-decide')).toContain('Question · dev-a · x9')
    await panel.unmount()
  })

  it('card_line_omits_empty_role_of_detected_item', async () => {
    const item = { ...queued('drift:out_of_scope:00', 'Pending path'), type: 'out_of_scope', step: null, role: '', options: ['Approve', 'Reject'], blocking: false, origin: 'detected' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [item] }))

    expect(panel.textsIn('to-decide')).toContain('Out of scope · Issue-level')
    await panel.unmount()
  })

  it('lists a pending request with its text, type, step and waiting time above the plan', async () => {
    const queue = [queued('r-1', 'Is the link valid on two devices?', waiting)]
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue }))

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Blocking',
      'Request: Is the link valid on two devices?',
      'Question · dev-a · s4',
      '38 min',
      'Blocking',
      'Send',
      '#42',
      'Add login',
      'No steps yet.',
    ])
    await panel.unmount()
  })

  it('keeps the order of the snapshot, without sorting by waiting time or id', async () => {
    const queue = [
      queued('r-z', 'Youngest first', { milliseconds: 60_000, label: '1 min' }),
      queued('r-a', 'Oldest last', { milliseconds: 90 * 60_000, label: '1 h 30 min' }),
    ]
    const panel = await renderPanel(async () => snapshotReply({ queue }))

    const texts = panel.texts()
    expect(texts.indexOf('Request: Youngest first')).toBeGreaterThan(-1)
    expect(texts.indexOf('Request: Youngest first')).toBeLessThan(texts.indexOf('Request: Oldest last'))
    await panel.unmount()
  })

  it('shows no waiting line for a request with no waiting time', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [queued('r-1', 'No instant')] }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Blocking', 'Request: No instant', 'Question · dev-a · s4', 'Blocking', 'Send', '#42', 'Add login', 'No steps yet.'])
    await panel.unmount()
  })

  const waitItem = (label: string, milliseconds: number, longWait: boolean) => ({
    ...queued('r-1', 'Which table?', { milliseconds, label }),
    ...(longWait ? { longWait: true } : {}),
  })

  it.each([
    { minutes: 29, color: '#fff', longWait: false },
    { minutes: 30, color: '#fa0', longWait: true },
    { minutes: 68, color: '#fa0', longWait: true },
  ])('waiting_time_amber_from_30_minutes ($minutes min)', async ({ minutes, color, longWait }) => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [], queue: [waitItem(`${minutes} min`, minutes * 60_000, longWait)] }),
    )

    expect(panel.styleOf(`${minutes} min`)?.color).toBe(color)
    await panel.unmount()
  })

  it('unreadable_raise_time_no_wait_no_amber', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [queued('r-1', 'No instant')] }))

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Blocking',
      'Request: No instant',
      'Question · dev-a · s4',
      'Blocking',
      'Send',
      '#42',
      'Add login',
      'No steps yet.',
    ])
    for (const line of panel.textsIn('to-decide')) expect(panel.styleOf(line)?.color).not.toBe('#fa0')
    await panel.unmount()
  })

  it('amber_follows_snapshot_marker_not_clock', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [], queue: [waitItem('5 min', 5 * 60_000, true)] }),
    )

    expect(panel.styleOf('5 min')?.color).toBe('#fa0')
    await panel.unmount()
  })

  it('labels a detected drift item Detected, with its options and no Blocking marker', async () => {
    const item = { ...queued('drift:added_step:00', 'Refactor the logger'), type: 'added_step', step: 's3', options: ['Approve', 'Reject'], blocking: false, origin: 'detected' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [item] }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Detected: Refactor the logger', 'Added step · dev-a · s3', 'Approve', 'Reject', 'Send', '#42', 'Add login', 'No steps yet.'])
    await panel.unmount()
  })

  // Q8: an issue-level item has no step; a path git lists is encoded like any other text.
  it('shows an issue-level drift item as Issue-level, its path encoded', async () => {
    const item = { ...queued('drift:out_of_scope:00', 'daemon/‮main.ts'), type: 'out_of_scope', step: null, role: '', options: ['Approve', 'Reject'], blocking: false, origin: 'detected' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [item] }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Detected: daemon/main.ts', 'Out of scope · Issue-level', 'Approve', 'Reject', 'Send', '#42', 'Add login', 'No steps yet.'])
    await panel.unmount()
  })

  it('says there is nothing to decide when the queue is empty', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [] }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', '#42', 'Add login', 'No steps yet.'])
    await panel.unmount()
  })

  it('says the requests cannot be read, and not that there is nothing to decide, when the snapshot flags them unreadable', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [], requestsUnreadable: true }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Requests cannot be read', '#42', 'Add login', 'No steps yet.'])
    expect(panel.styleOf('Requests cannot be read')?.color).toBe('#fff')
    await panel.unmount()
  })

  // Security round F3: an unreadable flag shows its notice even when the queue lists items (the true row moved below).
  it('lists the requests and says neither message when the requests are readable', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [], queue: [queued('r-1', 'Which table?', waiting)], requestsUnreadable: false }),
    )

    expect(panel.texts()).toContain('Request: Which table?')
    expect(panel.texts().some((text) => text === 'Requests cannot be read' || text === 'Nothing to decide.')).toBe(false)
    await panel.unmount()
  })

  it('says the requests cannot be read above the items it still lists when the snapshot flags them unreadable', async () => {
    const item = { ...queued('drift:added_step:00', 'Refactor the logger'), type: 'added_step', step: 's3', options: ['Approve', 'Reject'], blocking: false, origin: 'detected' }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [item], requestsUnreadable: true }))

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Requests cannot be read',
      'Detected: Refactor the logger',
      'Added step · dev-a · s3',
      'Approve',
      'Reject',
      'Send',
      '#42',
      'Add login',
      'No steps yet.',
    ])
    await panel.unmount()
  })

  it('draws the heading, the empty copy and every request line in the foreground colour', async () => {
    const empty = await renderPanel(async () => snapshotReply())
    expect(empty.styleOf('To decide')?.color).toBe('#fff')
    expect(empty.styleOf('Nothing to decide.')?.color).toBe('#fff')
    await empty.unmount()

    const panel = await renderPanel(async () => snapshotReply({ queue: [queued('r-1', 'Which table?', waiting)] }))
    for (const line of ['Request: Which table?', 'Question · dev-a · s4', '38 min']) {
      expect(panel.styleOf(line)?.color).toBe('#fff')
    }
    await panel.unmount()
  })

  it('shows no not-shown line when the snapshot omits no request', async () => {
    const panel = await renderPanel(async () => snapshotReply({ queue: [queued('r-1', 'Which table?', waiting)], omittedRequests: 0 }))

    expect(panel.texts().some((text) => text.startsWith('Requests not shown'))).toBe(false)
    await panel.unmount()
  })

  it('shows the omitted count after the rows, in the foreground colour', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({ steps: [], queue: [queued('r-1', 'Which table?', waiting)], omittedRequests: 3 }),
    )

    expect(panel.texts()).toEqual([
      'No active issues.',
      'To decide',
      'Blocking',
      'Request: Which table?',
      'Question · dev-a · s4',
      '38 min',
      'Blocking',
      'Send',
      'Requests not shown: 3',
      '#42',
      'Add login',
      'No steps yet.',
    ])
    expect(panel.styleOf('Requests not shown: 3')).toEqual({ color: '#fff' })
    await panel.unmount()
  })

  it('marks only the blocking request with a Blocking line in the warning colour, after its own rows', async () => {
    const queue = [queued('r-1', 'Approve the rollout?', waiting), { ...queued('r-2', 'FYI only'), blocking: false }]
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue }))

    const texts = panel.texts()
    expect(texts.slice(0, texts.indexOf('#42'))).toEqual([
      'No active issues.',
      'To decide',
      'Blocking',
      'Request: Approve the rollout?',
      'Question · dev-a · s4',
      '38 min',
      'Blocking',
      'Send',
      'Request: FYI only',
      'Question · dev-a · s4',
      'Send',
    ])
    expect(panel.textPropsOf('Blocking').style).toMatchObject({ backgroundColor: '#fa0', color: '#000' })
    expect(panel.styleOf('Request: Approve the rollout?')?.color).toBe('#fff')
    expect(panel.styleOf('Request: FYI only')?.color).toBe('#fff')
    await panel.unmount()
  })

  it('shows no Blocking line when every request is non-blocking', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [{ ...queued('r-1', 'Just a note'), blocking: false }] }))

    expect(panel.texts()).not.toContain('Blocking')
    await panel.unmount()
  })

  it('lists the queue with the plan error row when plan.json is rejected', async () => {
    const errors = [{ file: 'plan.json', location: null, field: null, message: 'malformed' }]
    const queue = [queued('r-1', 'Which table?', waiting)]
    const panel = await renderPanel(async () => snapshotReply({ issue: null, title: null, steps: [], queue, errors }))

    expect(panel.texts()).toEqual([
      'No active issues.',
      'Snapshot errors',
      'Fix .agent-flow/plan.json: correct what each line below names.',
      'plan.json · malformed',
      'To decide',
      'Blocking',
      'Request: Which table?',
      'Question · dev-a · s4',
      '38 min',
      'Blocking',
      'Send',
    ])
    await panel.unmount()
  })
})

describe('AgentFlowPanel plan-less to decide', () => {
  const planLess = (overrides: Record<string, unknown> = {}) => snapshotReply({ issue: null, title: null, steps: [], ...overrides })

  it('plan_less_empty_snapshot_shows_only_no_steps_yet', async () => {
    for (const compact of [false, true]) {
      const panel = await renderPanel(async () => planLess(), { compact })
      expect(panel.texts()).toEqual(['No active issues.', 'No steps yet.'])
      await panel.unmount()
    }
  })

  it('plan_less_waiting_request_shows_with_no_steps_row', async () => {
    const panel = await renderPanel(async () => planLess({ queue: [queued('r-1', 'Which table?')] }))

    expect(panel.texts()).toContain('To decide')
    expect(panel.texts()).toContain('Request: Which table?')
    expect(panel.texts()).toContain('Send')
    expect(() => panel.propsOf('plan-steps-row')).toThrow()
    await panel.unmount()
  })

  it('plan_less_plan_error_still_shows', async () => {
    const panel = await renderPanel(async () => planLess({ errors: [{ file: 'plan.json', location: null, field: null, message: 'malformed' }] }))

    expect(panel.texts()).toContain('Snapshot errors')
    expect(panel.texts()).toContain('plan.json · malformed')
    await panel.unmount()
  })

  it('plan_less_observed_steps_show_without_nothing_to_decide', async () => {
    const observed = (id: string, title: string) => ({ ...step(id, title), origin: 'observed', role: 'dev-a' })
    const panel = await renderPanel(async () =>
      planLess({ stepSource: 'observed', steps: [observed('o1', 'Write tests'), observed('o2', 'Implement')] }),
    )

    expect(panel.texts()).toEqual(expect.arrayContaining(['Write tests', 'Implement', 'dev-a']))
    expect(panel.texts()).not.toContain('Nothing to decide.')
    await panel.unmount()
  })

  it('plan_less_answered_last_request_keeps_the_reply_under_to_decide', async () => {
    vi.useFakeTimers()
    let answered = false
    const panel = await renderPanel(async (method) => {
      if (method !== 'get-snapshot') return { kind: 'answered', delivered: true }
      return planLess({ queue: answered ? [] : [queued('r-1', 'Which database?')] })
    })
    await panel.changeText('answer-r-1', 'Use Postgres')
    await panel.pressId('send-r-1')
    answered = true
    await settle(2_000)

    // The queue is empty again, so the card says so above the reply, as on a workspace with a plan.
    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Last answer to: Which database?', 'Answer sent.', 'No steps yet.'])
    await panel.unmount()
    vi.useRealTimers()
  })

  it('plan_less_unreadable_requests_keep_the_to_decide_card', async () => {
    const panel = await renderPanel(async () => planLess({ requestsUnreadable: true }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Requests cannot be read', 'No steps yet.'])
    await panel.unmount()
  })

  it('planned_empty_queue_keeps_nothing_to_decide', async () => {
    const panel = await renderPanel(async () => snapshotReply({ steps: [] }))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', '#42', 'Add login', 'No steps yet.'])
    await panel.unmount()
  })
})

describe('AgentFlowPanel current agent', () => {
  const inProgress = step('s1', 'Implement', 'in_progress', { milliseconds: 38 * 60_000, label: '38 min' })
  const agentOf = (state: string, role = 'dev-a') => ({ role, state })
  const withAgent = (currentAgent: unknown) => snapshotReply({ steps: [inProgress], currentStepId: 's1', currentAgent })

  it.each(['running', 'stopped', 'unknown'])('shows the role and the %s state right after the Current marker', async (state) => {
    const panel = await renderPanel(async () => withAgent(agentOf(state)))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Step 1 · Implement', 'No decisions yet.', '#42', 'Add login', 'Implement', 'In progress', '38 min', 'Current', 'Agent: dev-a', state])
    await panel.unmount()
  })

  it('shows no agent line and keeps the row intact when the snapshot has no current agent', async () => {
    const panel = await renderPanel(async () => withAgent(null))

    expect(panel.texts()).toEqual(['No active issues.', 'To decide', 'Nothing to decide.', 'Step 1 · Implement', 'No decisions yet.', '#42', 'Add login', 'Implement', 'In progress', '38 min', 'Current'])
    await panel.unmount()
  })

  it('shows the agent on the current step only', async () => {
    const steps = [step('s1', 'First', 'done'), step('s2', 'Second', 'in_progress')]
    const panel = await renderPanel(async () =>
      snapshotReply({ steps, currentStepId: 's2', currentAgent: agentOf('running') }),
    )

    const texts = panel.texts()
    expect(texts.filter((text) => text.startsWith('Agent:'))).toEqual(['Agent: dev-a'])
    expect(texts.indexOf('Agent: dev-a')).toBe(texts.indexOf('Current') + 1)
    await panel.unmount()
  })

  it('strips control characters from the role and keeps the state visible after a long role', async () => {
    const hostile = await renderPanel(async () => withAgent(agentOf('running', '\u{202E}evil\u0007')))
    expect(hostile.texts()).toContain('Agent: evil')
    await hostile.unmount()

    const long = await renderPanel(async () => withAgent(agentOf('running', 'r'.repeat(300))))
    expect(long.texts()).toContain(`Agent: ${'r'.repeat(199)}…`)
    expect(long.texts()).toContain('running')
    await long.unmount()
  })

  it('shows the real state as its own text when the role imitates a state', async () => {
    const panel = await renderPanel(async () => withAgent(agentOf('stopped', 'dev-a (running)')))

    expect(panel.texts().slice(-2)).toEqual(['Agent: dev-a (running)', 'stopped'])
    await panel.unmount()
  })

  it('draws the role in the foreground and the state muted, as the Agents card does, whatever the state', async () => {
    for (const state of ['running', 'stopped', 'unknown']) {
      const panel = await renderPanel(async () => withAgent(agentOf(state)))
      expect(panel.styleOf('Agent: dev-a')?.color).toBe('#fff')
      expect(panel.styleOf(state)?.color).toBe('#aaa')
      await panel.unmount()
    }
  })

  describe('across polls', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('shows the new state after the next poll without reopening the panel', async () => {
      let state = 'running'
      const invoke = vi.fn(async () => withAgent(agentOf(state)))
      const panel = await renderPanel(invoke)
      expect(panel.texts()).toContain('running')

      state = 'stopped'
      await settle(2_000)

      expect(invoke).toHaveBeenCalledTimes(2)
      expect(panel.texts()).toContain('stopped')
      expect(panel.texts()).not.toContain('running')
      await panel.unmount()
    })
  })
})

describe('AgentFlowPanel answer form', () => {
  const queue = [queued('r-1', 'Which database?'), queued('r-2', 'Which port?')]

  // The host serves the snapshot and answers each answer call with `reply`, recording every call.
  const hostAnswering = (reply: unknown, served: () => unknown[] = () => queue) => {
    const calls: { method: string; input: unknown }[] = []
    const invoke = async (method: string, input: unknown) => {
      calls.push({ method, input })
      return method === 'get-snapshot' ? snapshotReply({ steps: [], queue: served() }) : reply
    }
    return { calls, invoke }
  }

  const sendAnswer = async (panel: Awaited<ReturnType<typeof renderPanel>>, requestId: string, answer: string) => {
    await panel.changeText(`answer-${requestId}`, answer)
    await panel.pressId(`send-${requestId}`)
  }

  // The rows of one request, from its own row to the next request's.
  const rowsOf = (texts: string[], text: string): string[] => {
    const start = texts.indexOf(`Request: ${text}`)
    const next = texts.findIndex((row, index) => index > start && row.startsWith('Request: '))
    return texts.slice(start, next < 0 ? texts.indexOf('#42') : next)
  }

  it('sends the typed answer exactly, for its own request, in the panel workspace', async () => {
    const { calls, invoke } = hostAnswering({ kind: 'answered', delivered: true })
    const panel = await renderPanel(invoke, { workspaceId: 'w7' })

    await sendAnswer(panel, 'r-2', '  Use 5432  ')

    expect(calls.filter(({ method }) => method === 'answer-request')).toEqual([
      { method: 'answer-request', input: { workspaceId: 'w7', requestId: 'r-2', answer: '  Use 5432  ' } },
    ])
    await panel.unmount()
  })

  it.each([
    [true, 'Answer sent.', 'Answer saved. The agent was not woken.'],
    [false, 'Answer saved. The agent was not woken.', 'Answer sent.'],
  ])('on an answered reply delivered %s, shows "%s" under that request only, and not "%s"', async (delivered, shown, absent) => {
    const panel = await renderPanel(hostAnswering({ kind: 'answered', delivered }).invoke)

    await sendAnswer(panel, 'r-2', 'Use 5432')

    const texts = panel.texts()
    expect(rowsOf(texts, 'Which port?')).toContain(shown)
    expect(texts.filter((text) => text === shown)).toHaveLength(1)
    expect(texts).not.toContain(absent)
    expect(panel.styleOf(shown)).toEqual({ color: '#fff' })
    await panel.unmount()
  })

  it('says neither message on a refused reply', async () => {
    const panel = await renderPanel(hostAnswering({ kind: 'refused', reason: 'invalid-answer' }).invoke)

    await sendAnswer(panel, 'r-1', 'Use Postgres')

    expect(panel.texts()).not.toContain('Answer sent.')
    expect(panel.texts()).not.toContain('Answer saved. The agent was not woken.')
    await panel.unmount()
  })

  it('removes the last message while the next send waits for its reply', async () => {
    let answerCalls = 0
    const invoke = async (method: string) => {
      if (method === 'get-snapshot') return snapshotReply({ steps: [], queue })
      answerCalls += 1
      return answerCalls === 1 ? { kind: 'refused', reason: 'cannot-write' } : new Promise<never>(() => {})
    }
    const panel = await renderPanel(invoke)
    await sendAnswer(panel, 'r-1', 'Use Postgres')
    expect(panel.texts()).toContain('The answer could not be saved. Try again later.')

    await panel.pressId('send-r-1')

    expect(panel.texts()).not.toContain('The answer could not be saved. Try again later.')
    await panel.unmount()
  })

  it.each([
    ['still pending', new Promise<never>(() => {})],
    ['answered', { kind: 'answered', delivered: true }],
  ])('does not call the daemon again when Send is pressed while the first send is %s', async (_state, reply) => {
    const { calls, invoke } = hostAnswering(reply)
    const panel = await renderPanel(invoke)
    await sendAnswer(panel, 'r-1', 'Use Postgres')

    await panel.pressId('send-r-1')

    expect(calls.filter(({ method }) => method === 'answer-request')).toHaveLength(1)
    await panel.unmount()
  })

  it('calls the daemon once for two presses on Send in the same tick', async () => {
    const { calls, invoke } = hostAnswering(new Promise<never>(() => {}))
    const panel = await renderPanel(invoke)
    await panel.changeText('answer-r-1', 'Use Postgres')

    await panel.pressIdTwice('send-r-1')

    expect(calls.filter(({ method }) => method === 'answer-request')).toHaveLength(1)
    await panel.unmount()
  })

  it('one_tap_send_keyboard_open', async () => {
    const { calls, invoke } = hostAnswering({ kind: 'answered', delivered: true }, () => [queued('r-1', 'Which database?')])
    const panel = await renderPanel(invoke, { compact: true })

    expect(panel.propsOf('panel-scroll').keyboardShouldPersistTaps).toBe('handled')
    await panel.changeText('answer-r-1', 'Use Postgres')
    await panel.pressId('send-r-1')

    expect(calls.filter(({ method }) => method === 'answer-request')).toEqual([
      { method: 'answer-request', input: { workspaceId: 'w1', requestId: 'r-1', answer: 'Use Postgres' } },
    ])
    expect(panel.texts()).toContain('Answer sent.')
    await panel.unmount()
  })

  it.each([
    ['Which database?', 'Answer to Which database?'],
    ['‮evil\u0007', 'Answer to evil'],
  ])('names the field of the request %j "%s" and gives Send the button role', async (text, label) => {
    const panel = await renderPanel(hostAnswering({ kind: 'answered', delivered: true }, () => [queued('r-1', text)]).invoke)

    expect(panel.propsOf('answer-r-1').accessibilityLabel).toBe(label)
    expect(panel.propsOf('send-r-1').accessibilityRole).toBe('button')
    await panel.unmount()
  })

  it('forgets the drafts, the replies and the sends when the workspace changes', async () => {
    const { calls, invoke } = hostAnswering({ kind: 'answered', delivered: true })
    const panel = await renderPanel(invoke, { workspaceId: 'w1' })
    await panel.changeText('answer-r-2', 'Use 5432')
    await sendAnswer(panel, 'r-1', 'Use Postgres')

    await panel.update('w2')

    expect(panel.valueOf('answer-r-1')).toBe('')
    expect(panel.valueOf('answer-r-2')).toBe('')
    expect(panel.texts()).not.toContain('Answer sent.')
    await sendAnswer(panel, 'r-1', 'Use Postgres')
    expect(calls.filter(({ method }) => method === 'answer-request')).toHaveLength(2)
    await panel.unmount()
  })

  it('says the request was already answered on an already-answered refusal', async () => {
    const panel = await renderPanel(hostAnswering({ kind: 'refused', reason: 'already-answered' }).invoke)

    await sendAnswer(panel, 'r-1', 'Use Postgres')

    expect(rowsOf(panel.texts(), 'Which database?')).toContain('This request has already been answered.')
    await panel.unmount()
  })

  describe('with options', () => {
    const withOptions = { ...queued('r-1', 'Which database?'), options: ['Option A', 'Option B'] }
    const answers = (calls: { method: string; input: unknown }[]) =>
      calls.filter(({ method }) => method === 'answer-request').map(({ input }) => (input as { answer: string }).answer)

    it('offers each option of its request and none to a request without options', async () => {
      const panel = await renderPanel(hostAnswering({ kind: 'answered', delivered: true }, () => [withOptions, queued('r-2', 'Which port?')]).invoke)

      const texts = panel.texts()
      expect(rowsOf(texts, 'Which database?')).toEqual(expect.arrayContaining(['Option A', 'Option B']))
      expect(rowsOf(texts, 'Which port?')).not.toContain('Option A')
      await panel.unmount()
    })

    it('fills the answer field when an option is chosen, and sends it exactly as offered', async () => {
      const { calls, invoke } = hostAnswering({ kind: 'answered', delivered: true }, () => [withOptions])
      const panel = await renderPanel(invoke)

      await panel.press('Option B')
      expect(panel.valueOf('answer-r-1')).toBe('Option B')
      await panel.pressId('send-r-1')

      expect(answers(calls)).toEqual(['Option B'])
      await panel.unmount()
    })

    it('shows an option without its control and bidi characters but sends the raw option', async () => {
      const hostile = '‮evil\u0007'
      const { calls, invoke } = hostAnswering({ kind: 'answered', delivered: true }, () => [{ ...withOptions, options: [hostile] }])
      const panel = await renderPanel(invoke)

      expect(rowsOf(panel.texts(), 'Which database?')).toContain('evil')
      expect(panel.texts()).not.toContain(hostile)
      await panel.press('evil')
      await panel.pressId('send-r-1')

      expect(answers(calls)).toEqual([hostile])
      await panel.unmount()
    })

    it('sends only the typed answer when it replaces a chosen option', async () => {
      const { calls, invoke } = hostAnswering({ kind: 'answered', delivered: true }, () => [withOptions])
      const panel = await renderPanel(invoke)

      await panel.press('Option A')
      await panel.changeText('answer-r-1', 'Use Postgres')
      await panel.pressId('send-r-1')

      expect(answers(calls)).toEqual(['Use Postgres'])
      await panel.unmount()
    })
  })

  describe('across polls', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('keeps a typed draft with its own request when the queue order changes between polls', async () => {
      let flipped = false
      const panel = await renderPanel(hostAnswering({ kind: 'answered', delivered: true }, () => (flipped ? [...queue].reverse() : queue)).invoke)
      await panel.changeText('answer-r-1', 'Use Postgres')

      flipped = true
      await settle(2_000)

      expect(panel.valueOf('answer-r-1')).toBe('Use Postgres')
      expect(panel.valueOf('answer-r-2')).toBe('')
      await panel.unmount()
    })

    // The host serves the queue, or fails the snapshot call with `outage` while `down` is set; answer calls go to `answer`.
    const hostWithOutage = (outage: () => unknown, answer: () => unknown = () => ({ kind: 'answered', delivered: true })) => {
      const state = { down: false, answerCalls: 0 }
      const invoke = async (method: string) => {
        if (method === 'answer-request') {
          state.answerCalls += 1
          return answer()
        }
        return state.down ? outage() : snapshotReply({ steps: [], queue })
      }
      return { state, invoke }
    }

    it.each([
      ['gets no answer', () => Promise.reject(new Error('down')), true],
      ['is refused', () => ({ kind: 'refused', reason: 'unknown-worktree' }), false],
    ])('keeps a typed draft through a poll that %s', async (_outcome, outage, snapshotStays) => {
      const { state, invoke } = hostWithOutage(outage)
      const panel = await renderPanel(invoke)
      await panel.changeText('answer-r-1', 'Use Postgres')

      state.down = true
      await settle(2_000)
      expect(panel.texts().includes('Add login')).toBe(snapshotStays)
      state.down = false
      await settle(2_000)

      expect(panel.valueOf('answer-r-1')).toBe('Use Postgres')
      await panel.unmount()
    })

    it('keeps a waiting send through a failed poll: Send stays blocked', async () => {
      const { state, invoke } = hostWithOutage(() => Promise.reject(new Error('down')), () => new Promise<never>(() => {}))
      const panel = await renderPanel(invoke)
      await sendAnswer(panel, 'r-1', 'Use Postgres')

      state.down = true
      await settle(2_000)
      state.down = false
      await settle(2_000)
      await panel.pressId('send-r-1')

      expect(state.answerCalls).toBe(1)
      await panel.unmount()
    })

    it('shows a reply that came back during a failed poll once the queue is back, and blocks a second send', async () => {
      let release!: (reply: unknown) => void
      const { state, invoke } = hostWithOutage(
        () => Promise.reject(new Error('down')),
        () => new Promise((resolve) => (release = resolve)),
      )
      const panel = await renderPanel(invoke)
      await sendAnswer(panel, 'r-1', 'Use Postgres')

      state.down = true
      await settle(2_000)
      await act(async () => {
        release({ kind: 'answered', delivered: false })
      })
      state.down = false
      await settle(2_000)
      await panel.pressId('send-r-1')

      expect(rowsOf(panel.texts(), 'Which database?')).toContain('Answer saved. The agent was not woken.')
      expect(state.answerCalls).toBe(1)
      await panel.unmount()
    })

    // The host serves the queue until `answered` is set, then the queue without r-1, as after its answer is written.
    const hostAnsweringThenDropping = (reply: unknown, rows = queue) => {
      const state = { answered: false }
      const { calls, invoke } = hostAnswering(reply, () => (state.answered ? rows.slice(1) : rows))
      return { state, calls, invoke }
    }

    const answerAndLeave = async (reply: unknown, rows = queue) => {
      const { state, invoke } = hostAnsweringThenDropping(reply, rows)
      const panel = await renderPanel(invoke)
      await sendAnswer(panel, 'r-1', 'Use Postgres')
      state.answered = true
      await settle(2_000)
      return panel
    }

    it.each([
      [true, 'Answer sent.'],
      [false, 'Answer saved. The agent was not woken.'],
    ])('keeps the reply delivered %s on screen, after the rows, once its request leaves the queue', async (delivered, shown) => {
      const panel = await answerAndLeave({ kind: 'answered', delivered })

      const texts = panel.texts()
      expect(texts.slice(0, texts.indexOf('#42'))).toEqual([
        'No active issues.',
        'To decide',
        'Blocking',
        'Request: Which port?',
        'Question · dev-a · s4',
        'Blocking',
        'Send',
        'Last answer to: Which database?',
        shown,
      ])
      expect(panel.styleOf('Last answer to: Which database?')).toEqual({ color: '#fff' })
      expect(panel.styleOf(shown)).toEqual({ color: '#fff' })
      await panel.unmount()
    })

    it('names the request of the last answer as safe plain text', async () => {
      const panel = await answerAndLeave({ kind: 'answered', delivered: true }, [queued('r-1', '‮evil\u0007'), ...queue.slice(1)])

      expect(panel.texts()).toContain('Last answer to: evil')
      await panel.unmount()
    })

    it('drops the last answer at the next send', async () => {
      const panel = await answerAndLeave({ kind: 'answered', delivered: true })

      await sendAnswer(panel, 'r-2', 'Use 5432')

      expect(panel.texts().some((text) => text.startsWith('Last answer to:'))).toBe(false)
      await panel.unmount()
    })

    it('keeps no last answer for a refused reply once its request leaves the queue', async () => {
      const panel = await answerAndLeave({ kind: 'refused', reason: 'already-answered' })

      expect(panel.texts().some((text) => text.startsWith('Last answer to:'))).toBe(false)
      expect(panel.texts()).not.toContain('This request has already been answered.')
      await panel.unmount()
    })

    it('drops the last answer when the workspace changes', async () => {
      const panel = await answerAndLeave({ kind: 'answered', delivered: true })

      await panel.update('w2')

      expect(panel.texts().some((text) => text.startsWith('Last answer to:'))).toBe(false)
      await panel.unmount()
    })
  })
})

describe('AgentFlowPanel, the contradicted claim mark (S5)', () => {
  const contradictedStep = (id: string, title: string) => ({
    ...step(id, title, 'done'),
    facts: [
      {
        origin: 'contradicted' as const,
        source: 'vitest',
        label: 'Marked done, but the latest run failed: 3 of 5 passed',
      },
    ],
  })

  it('shows_claim_contradicted_on_the_contradicted_step_only', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({
        steps: [contradictedStep('s1', 'Write tests'), step('s2', 'Implement', 'done')],
      }),
    )

    const row = panel.textsIn('plan-steps-row')
    const mark = '1 claim contradicted'
    expect(row.filter((text) => text === mark)).toHaveLength(1)
    expect(row.indexOf(mark)).toBeGreaterThan(row.indexOf('Write tests'))
    expect(row.indexOf(mark)).toBeLessThan(row.indexOf('Implement'))
    await panel.unmount()
  })

  it('shows_no_claim_contradicted_when_no_step_is_contradicted', async () => {
    const panel = await renderPanel(async () =>
      snapshotReply({
        steps: [
          {
            ...step('s1', 'Write tests', 'done'),
            facts: [{ origin: 'verified' as const, source: 'vitest', label: '5 of 5 passed' }],
          },
          step('s2', 'Implement', 'done'),
        ],
      }),
    )

    expect(panel.textsIn('plan-steps-row').filter((text) => text.endsWith('claim contradicted'))).toEqual([])
    await panel.unmount()
  })
})

// S22 (F2 of the feature barrier): the plan rail shows the loop mark, and only on a looping step.
describe('AgentFlowPanel, the loop mark (S22)', () => {
  const loopingStep = (id: string, title: string) => ({ ...step(id, title), looping: true })

  it('shows Looping on the step the snapshot marks and on no other', async () => {
    const invoke = async () =>
      snapshotReply({ steps: [loopingStep('s1', 'Write tests'), step('s2', 'Implement'), step('s3', 'Open PR')] })
    const panel = await renderPanel(invoke, { workspaceId: 'w7' })
    expect(panel.texts().filter((text: string) => text === 'Looping')).toHaveLength(1)
  })

  it('shows no Looping when no step carries the mark', async () => {
    const invoke = async () => snapshotReply()
    const panel = await renderPanel(invoke, { workspaceId: 'w7' })
    expect(panel.texts().filter((text: string) => text === 'Looping')).toHaveLength(0)
  })
})

describe('AgentFlowPanel active issues', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps_snapshot_on_screen_and_offers_no_editing_or_workspace_switch_action', async () => {
    const calls: { method: string; input: unknown }[] = []
    const invoke = async (method: string, input: unknown) => {
      calls.push({ method, input })
      if (method === 'get-running-agents') return emptyRunningAgentsReply
      return method === 'get-active-issues' ? activeReply('w8', '#43', 'Fix queue', 'looping') : snapshotReply()
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w7' })

    const texts = panel.texts()
    expect(texts).toContain('Add login')
    expect(texts).toContain('#43')
    expect(texts).toContain('Fix queue')
    expect(texts).toContain('Looping')
    expect(calls).toHaveLength(3)
    expect(calls).toEqual(
      expect.arrayContaining([
        { method: 'get-snapshot', input: { workspaceId: 'w7' } },
        { method: 'get-active-issues', input: { workspaceId: 'w7' } },
        { method: 'get-running-agents', input: { workspaceId: 'w7' } },
      ]),
    )
    await expect(panel.press('#43')).rejects.toThrow('no pressable holds "#43"')
    expect(calls).toHaveLength(3)
    await panel.unmount()
  })

  it('reads active issues once per workspace and ignores a late reply after the workspace changes', async () => {
    const pending = new Map<string, (reply: unknown) => void>()
    const invoke = vi.fn(async (method: string, input: unknown) => {
      const { workspaceId } = input as { workspaceId: string }
      if (method === 'get-active-issues') {
        return new Promise<unknown>((resolve) => {
          pending.set(workspaceId, resolve)
        })
      }
      return snapshotReply({ title: workspaceId })
    })
    const activeCalls = () => invoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })
    expect(activeCalls()).toHaveLength(1)

    await panel.update('w2')
    expect(activeCalls()).toHaveLength(2)
    expect(panel.texts()).toContain('w2')

    await act(async () => {
      pending.get('w1')?.(activeReply('w1', '#45', 'Late reply', 'unknown'))
    })
    expect(panel.texts()).not.toContain('Late reply')

    await act(async () => {
      pending.get('w2')?.(activeReply('w2', '#46', 'Current reply', 'progressing'))
    })
    expect(panel.texts()).toContain('Current reply')

    await settle(1_999)
    expect(activeCalls()).toHaveLength(2)
    await settle(1)
    expect(activeCalls()).toHaveLength(3)
    await panel.unmount()
  })

  it('keeps the snapshot and shows fixed copy when the active-issues read fails', async () => {
    const invoke = vi.fn(async (method: string) => {
      if (method === 'get-active-issues') throw new Error('secret active-issue detail')
      return snapshotReply()
    })
    const panel = await renderPanelWithHost(invoke)

    expect(invoke).toHaveBeenCalledWith('get-active-issues', { workspaceId: 'w1' })
    expect(panel.texts()).toContain('Add login')
    expect(panel.texts()).toContain('Active issues could not be loaded.')
    expect(panel.texts().join(' ')).not.toContain('secret active-issue detail')
    expect(panel.styleOf('Active issues could not be loaded.')).toEqual({ color: '#f00' })
    await panel.unmount()
  })

  it('polls_active_issues_every_two_seconds_and_shows_waiting_on_you_without_reopening', async () => {
    let waiting = false
    const entries = () =>
      Array.from({ length: 20 }, (_, index) => ({
        workspaceId: `w${index + 1}`,
        snapshot: snapshotReply({ issue: `#${index + 1}`, title: `Issue ${index + 1}` }).snapshot,
        attention: index === 0 && waiting ? 'waiting_on_you' : 'progressing',
      }))
    const invoke = vi.fn(async (method: string) => {
      if (method === 'get-active-issues') {
        return { kind: 'active-issues', scope: 'current-project', entries: entries(), omittedActiveIssues: 0, attentionRefresh: 'poll' }
      }
      return snapshotReply({ issue: null, title: null })
    })
    const activeCalls = () => invoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const panel = await renderPanelWithHost(invoke)
    expect(panel.texts().filter((text) => /^#\d+$/.test(text))).toHaveLength(20)
    expect(panel.texts()).not.toContain('Waiting on you')

    waiting = true
    await settle(1_999)
    expect(activeCalls()).toHaveLength(1)
    await settle(1)
    expect(activeCalls()).toHaveLength(2)
    expect(panel.texts()).toContain('Waiting on you')
    expect(panel.texts().filter((text) => /^#\d+$/.test(text))).toHaveLength(20)
    await panel.unmount()
  })

  it('drops_an_issue_from_the_strip_on_the_next_poll_after_its_last_plan_step_is_done', async () => {
    let done = false
    const issue = () => ({
      workspaceId: 'w8',
      snapshot: snapshotReply({
        issue: '#43',
        title: 'Fix queue',
        steps: [step('s1', 'Implement', done ? 'done' : 'in_progress')],
      }).snapshot,
      attention: 'progressing',
    })
    const invoke = vi.fn(async (method: string) => {
      if (method === 'get-active-issues') {
        return { kind: 'active-issues', scope: 'current-project', entries: done ? [] : [issue()], omittedActiveIssues: 0, attentionRefresh: 'poll' }
      }
      return snapshotReply({ issue: null, title: null })
    })
    const panel = await renderPanelWithHost(invoke)
    expect(panel.texts()).toContain('#43')

    done = true
    await settle(2_000)
    expect(panel.texts()).not.toContain('#43')
    expect(panel.texts()).toContain('No active issues.')
    await panel.unmount()
  })

  it('stops_polling_on_unmount_and_never_overlaps_a_pending_round', async () => {
    const pending: ((reply: unknown) => void)[] = []
    const invoke = vi.fn((method: string) => {
      if (method === 'get-active-issues') {
        return new Promise((resolve) => {
          pending.push(resolve)
        })
      }
      return Promise.resolve(snapshotReply())
    })
    const activeCalls = () => invoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const panel = await renderPanelWithHost(invoke)
    expect(activeCalls()).toHaveLength(1)

    await settle(10_000)
    expect(activeCalls()).toHaveLength(1)

    await act(async () => {
      pending[0]?.(activeReply('w8', '#43', 'Fix queue'))
    })
    await settle(2_000)
    expect(activeCalls()).toHaveLength(2)

    await panel.unmount()
    await settle(10_000)
    expect(activeCalls()).toHaveLength(2)
  })

  it('the_strip_stops_polling_after_a_bound_failure_and_makes_no_poll_before_a_workspace_change', async () => {
    const invoke = vi.fn(async (method: string) => {
      if (method === 'get-active-issues') return activeReply('w8', '#43', 'Fix queue', 'progressing', 'push')
      return snapshotReply()
    })
    const activeCalls = () => invoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const panel = await renderPanelWithHost(invoke)
    expect(activeCalls()).toHaveLength(1)
    expect(panel.texts()).toContain('#43')

    await settle(10_000)
    expect(activeCalls()).toHaveLength(1)
    await panel.unmount()
  })

  it('a_pushed_workspace_change_after_expiry_refreshes_once_and_a_within_bound_reply_rearms_polling', async () => {
    let expired = true
    const invoke = vi.fn(async (method: string) => {
      if (method === 'get-active-issues') {
        return activeReply(
          'w8',
          '#43',
          'Fix queue',
          expired ? 'progressing' : 'waiting_on_you',
          expired ? 'push' : 'poll',
        )
      }
      return snapshotReply()
    })
    const activeCalls = () => invoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const panel = await renderPanelWithHost(invoke)
    expect(activeCalls()).toHaveLength(1)

    await settle(3_000)
    expect(activeCalls()).toHaveLength(1)

    expired = false
    await panel.notifyWorkspaceChange()
    expect(activeCalls()).toHaveLength(2)
    expect(panel.texts()).toContain('Waiting on you')

    await settle(2_000)
    expect(activeCalls()).toHaveLength(3)
    await panel.unmount()
  })

  it('a_push_while_polling_is_healthy_causes_no_call_and_a_push_during_a_round_coalesces_to_one', async () => {
    const healthyInvoke = vi.fn(async (method: string) => {
      if (method === 'get-active-issues') return activeReply('w8', '#43', 'Fix queue', 'progressing', 'poll')
      return snapshotReply()
    })
    const healthyCalls = () => healthyInvoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const healthy = await renderPanelWithHost(healthyInvoke)
    expect(healthyCalls()).toHaveLength(1)

    await healthy.notifyWorkspaceChange()
    expect(healthyCalls()).toHaveLength(1)
    await healthy.unmount()

    const pending: ((reply: unknown) => void)[] = []
    let activeRounds = 0
    const invoke = vi.fn((method: string) => {
      if (method === 'get-active-issues') {
        activeRounds += 1
        if (activeRounds === 1) {
          return Promise.resolve(activeReply('w8', '#43', 'Fix queue', 'progressing', 'push'))
        }
        return new Promise((resolve) => {
          pending.push(resolve)
        })
      }
      return Promise.resolve(snapshotReply())
    })
    const activeCalls = () => invoke.mock.calls.filter(([method]) => method === 'get-active-issues')
    const panel = await renderPanelWithHost(invoke)
    expect(activeCalls()).toHaveLength(1)

    await panel.notifyWorkspaceChange()
    expect(activeCalls()).toHaveLength(2)
    await panel.notifyWorkspaceChange()
    await panel.notifyWorkspaceChange()
    expect(activeCalls()).toHaveLength(2)

    await act(async () => {
      pending[0]?.(activeReply('w8', '#43', 'Fix queue', 'progressing', 'push'))
    })
    expect(activeCalls()).toHaveLength(3)

    await act(async () => {
      pending[1]?.(activeReply('w8', '#43', 'Fix queue', 'progressing', 'push'))
    })
    await panel.unmount()
  })
})

describe('AgentFlowPanel running agent picker', () => {
  const choice = (workspaceId: string) => ({
    workspaceId,
    label: `Running agent · ${workspaceId}`,
    state: 'running' as const,
  })

  it('chooser_selects_a_plan_less_running_agent_and_shows_it_selected_with_state_running', async () => {
    const calls: { method: string; input: unknown }[] = []
    const invoke = async (method: string, input: unknown) => {
      calls.push({ method, input })
      if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7')] }
      if (method === 'select-agent') return { kind: 'selected', selection: choice('w7') }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      return snapshotReply()
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })

    await panel.press('Running agent · w7')

    expect(calls).toContainEqual({ method: 'get-running-agents', input: { workspaceId: 'w1' } })
    expect(calls).toContainEqual({ method: 'select-agent', input: { workspaceId: 'w1', chosenWorkspaceId: 'w7' } })
    const texts = panel.texts()
    const selectedAt = texts.indexOf('Selected agent')
    expect(selectedAt).toBeGreaterThanOrEqual(0)
    expect(texts.slice(selectedAt + 1, selectedAt + 3)).toEqual(['Running agent · w7', 'running'])
    await panel.unmount()
  })

  it('chooser_refuses_idle_closed_foreign_and_unknown_choices', async () => {
    const choices = [choice('w7'), choice('w8'), choice('w9'), choice('w10')]
    const refusals: Record<string, unknown> = {
      w7: { kind: 'refused', reason: 'ineligible-agent' },
      w8: { kind: 'refused', reason: 'ineligible-agent' },
      w9: { kind: 'refused', reason: 'ineligible-agent' },
      w10: { kind: 'refused', reason: 'unknown-worktree' },
    }
    const selects: unknown[] = []
    const invoke = async (method: string, input: unknown) => {
      if (method === 'get-running-agents') return { kind: 'running-agents', choices }
      if (method === 'select-agent') {
        selects.push(input)
        return refusals[(input as { chosenWorkspaceId: string }).chosenWorkspaceId]
      }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      return snapshotReply()
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })

    for (const offered of choices) {
      await panel.press(offered.label)
      expect(panel.texts()).not.toContain('Selected agent')
      expect(panel.texts()).not.toContain('running')
    }
    expect(selects).toEqual(
      choices.map((offered) => ({ workspaceId: 'w1', chosenWorkspaceId: offered.workspaceId })),
    )
    await panel.unmount()
  })

  it('pressing_the_selected_plan_less_row_opens_worktree_w7_detail', async () => {
    const calls: { method: string; input: unknown }[] = []
    const invoke = async (method: string, input: unknown) => {
      calls.push({ method, input })
      if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7')] }
      if (method === 'select-agent') return { kind: 'selected', selection: choice('w7') }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      const { workspaceId } = input as { workspaceId: string }
      return snapshotReply({ title: `Worktree ${workspaceId} detail` })
    }
    const snapshotCallsFor = (workspaceId: string) =>
      calls.filter(
        ({ method, input }) =>
          method === 'get-snapshot' && (input as { workspaceId: string }).workspaceId === workspaceId,
      )
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })

    await panel.press('Running agent · w7')
    expect(snapshotCallsFor('w7')).toHaveLength(0)

    await expect(panel.press('Running agent · w7')).resolves.toBeUndefined()
    expect(snapshotCallsFor('w7')).toHaveLength(1)
    expect(panel.texts()).toContain('Worktree w7 detail')
    await panel.unmount()
  })

  it('choosing_running_agent_w8_replaces_the_selected_w7_and_closes_its_detail', async () => {
    const invoke = async (method: string, input: unknown) => {
      if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7'), choice('w8')] }
      if (method === 'select-agent') {
        const { chosenWorkspaceId } = input as { chosenWorkspaceId: string }
        return { kind: 'selected', selection: choice(chosenWorkspaceId) }
      }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      const { workspaceId } = input as { workspaceId: string }
      return snapshotReply({ title: `Worktree ${workspaceId} detail` })
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })
    await panel.press('Running agent · w7')
    await panel.press('Running agent · w7')
    expect(panel.texts()).toContain('Worktree w7 detail')

    await panel.press('Running agent · w8')

    const texts = panel.texts()
    const selectedAt = texts.indexOf('Selected agent')
    expect(selectedAt).toBeGreaterThanOrEqual(0)
    expect(texts.slice(selectedAt + 1, selectedAt + 3)).toEqual(['Running agent · w8', 'running'])
    expect(texts.filter((text) => text === 'Selected agent')).toHaveLength(1)
    expect(texts).not.toContain('Worktree w7 detail')
    expect(texts).toContain('Worktree w1 detail')
    await panel.unmount()
  })

  it('a_refused_choice_keeps_the_previous_selected_agent_and_its_state', async () => {
    const invoke = async (method: string, input: unknown) => {
      if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7'), choice('w8')] }
      if (method === 'select-agent') {
        const { chosenWorkspaceId } = input as { chosenWorkspaceId: string }
        return chosenWorkspaceId === 'w7'
          ? { kind: 'selected', selection: choice('w7') }
          : { kind: 'refused', reason: 'ineligible-agent' }
      }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      const { workspaceId } = input as { workspaceId: string }
      return snapshotReply({ title: `Worktree ${workspaceId} detail` })
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })
    await panel.press('Running agent · w7')
    await panel.press('Running agent · w7')
    expect(panel.texts()).toContain('Worktree w7 detail')

    await panel.press('Running agent · w8')

    const texts = panel.texts()
    const selectedAt = texts.indexOf('Selected agent')
    expect(selectedAt).toBeGreaterThanOrEqual(0)
    expect(texts.slice(selectedAt + 1, selectedAt + 3)).toEqual(['Running agent · w7', 'running'])
    expect(texts).toContain('Worktree w7 detail')
    await panel.unmount()
  })

  it('clearing_the_selection_removes_the_row_and_closes_the_open_detail', async () => {
    const invoke = async (method: string, input: unknown) => {
      if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7')] }
      if (method === 'select-agent') return { kind: 'selected', selection: choice('w7') }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      const { workspaceId } = input as { workspaceId: string }
      return snapshotReply({ title: `Worktree ${workspaceId} detail` })
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })
    await panel.press('Running agent · w7')
    await panel.press('Running agent · w7')
    expect(panel.texts()).toContain('Worktree w7 detail')
    expect(panel.texts()).toContain('Clear selection')

    await panel.press('Clear selection')

    const texts = panel.texts()
    expect(texts).not.toContain('Selected agent')
    expect(texts).not.toContain('Clear selection')
    expect(texts).not.toContain('Worktree w7 detail')
    expect(texts).toContain('Worktree w1 detail')
    await panel.unmount()
  })

  it('the_panel_forgets_the_selection_when_its_workspace_changes', async () => {
    const invoke = async (method: string, input: unknown) => {
      if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7')] }
      if (method === 'select-agent') return { kind: 'selected', selection: choice('w7') }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      const { workspaceId } = input as { workspaceId: string }
      return snapshotReply({ title: `Worktree ${workspaceId} detail` })
    }
    const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })
    await panel.press('Running agent · w7')
    await panel.press('Running agent · w7')
    expect(panel.texts()).toContain('Worktree w7 detail')

    await panel.update('w2')

    const texts = panel.texts()
    expect(texts).not.toContain('Selected agent')
    expect(texts).not.toContain('Worktree w7 detail')
    await panel.unmount()
  })

  const gone = 'That agent is no longer available'

  // w7 is accepted; w8 is refused, after which the host lists nobody.
  const refusingInvoke = () => {
    let listed = [choice('w7'), choice('w8')]
    let lists = 0
    const invoke = async (method: string, input: unknown) => {
      if (method === 'get-running-agents') {
        lists += 1
        return { kind: 'running-agents', choices: listed }
      }
      if (method === 'select-agent') {
        const { chosenWorkspaceId } = input as { chosenWorkspaceId: string }
        if (chosenWorkspaceId === 'w7') return { kind: 'selected', selection: choice('w7') }
        if (chosenWorkspaceId === 'w9') throw new Error('transport')
        listed = []
        return { kind: 'refused', reason: 'ineligible-agent' }
      }
      if (method === 'get-active-issues') return emptyActiveIssuesReply
      return snapshotReply()
    }
    return { invoke, lists: () => lists, offer: (...ids: string[]) => (listed = ids.map(choice)) }
  }

  it('a_refusal_with_nothing_left_to_offer_still_explains_itself', async () => {
    const host = refusingInvoke()
    const panel = await renderPanelWithHost(host.invoke, { workspaceId: 'w1' })
    expect(panel.texts()).not.toContain(gone)

    await panel.press('Running agent · w8')

    expect(panel.texts()).toContain(gone)
    expect(panel.texts()).not.toContain('Running agent · w8')
    expect(host.lists()).toBe(2)
    await panel.unmount()
  })

  it.each([
    ['an accepted choice', (panel: Awaited<ReturnType<typeof renderPanelWithHost>>) => panel.press('Running agent · w7')],
    ['a workspace change', (panel: Awaited<ReturnType<typeof renderPanelWithHost>>) => panel.update('w2')],
    ['clearing the selection', (panel: Awaited<ReturnType<typeof renderPanelWithHost>>) => panel.press('Clear selection')],
  ] as const)('the_refusal_message_goes_after_%s', async (_, act_) => {
    const host = refusingInvoke()
    // An accepted choice needs a choice still on offer after the refusal, so that case keeps its list.
    const refusing = host.invoke
    if (_ === 'an accepted choice') {
      host.invoke = async (method: string, input: unknown) =>
        method === 'get-running-agents'
          ? { kind: 'running-agents', choices: [choice('w7'), choice('w8')] }
          : refusing(method, input)
    }
    const panel = await renderPanelWithHost(host.invoke, { workspaceId: 'w1' })
    await panel.press('Running agent · w7')
    host.offer('w7', 'w8')
    await panel.press('Running agent · w8')
    expect(panel.texts()).toContain(gone)
    // Offer w7 again, under another id than the selected one, so that it can be chosen.
    host.offer('w7')
    if (_ === 'an accepted choice') {
      await panel.press('Clear selection')
      host.offer('w7', 'w8')
      await panel.press('Running agent · w8')
    }

    await act_(panel)

    expect(panel.texts()).not.toContain(gone)
    await panel.unmount()
  })

  it('a_choice_that_fails_to_reach_the_host_says_nothing_and_does_not_refresh', async () => {
    const host = refusingInvoke()
    host.offer('w9')
    const panel = await renderPanelWithHost(host.invoke, { workspaceId: 'w1' })

    await panel.press('Running agent · w9')

    expect(panel.texts()).not.toContain(gone)
    expect(host.lists()).toBe(1)
    await panel.unmount()
  })

  describe('open detail polling', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('the_open_detail_polls_the_selected_worktree_snapshot', async () => {
      const calls: { method: string; input: unknown }[] = []
      let detailTitle = 'Worktree w7 detail'
      const invoke = async (method: string, input: unknown) => {
        calls.push({ method, input })
        if (method === 'get-running-agents') return { kind: 'running-agents', choices: [choice('w7')] }
        if (method === 'select-agent') return { kind: 'selected', selection: choice('w7') }
        if (method === 'get-active-issues') return emptyActiveIssuesReply
        const { workspaceId } = input as { workspaceId: string }
        return snapshotReply({ title: workspaceId === 'w7' ? detailTitle : `Worktree ${workspaceId} detail` })
      }
      const detailCalls = () =>
        calls.filter(
          ({ method, input }) =>
            method === 'get-snapshot' && (input as { workspaceId: string }).workspaceId === 'w7',
        )
      const panel = await renderPanelWithHost(invoke, { workspaceId: 'w1' })

      await panel.press('Running agent · w7')
      await panel.press('Running agent · w7')
      expect(panel.texts()).toContain('Worktree w7 detail')
      expect(detailCalls()).toHaveLength(1)

      detailTitle = 'Worktree w7 refreshed'
      await settle(1_999)
      expect(detailCalls()).toHaveLength(1)
      await settle(1)
      expect(detailCalls()).toHaveLength(2)
      expect(panel.texts()).toContain('Worktree w7 refreshed')
      await panel.unmount()
    })
  })
})

describe('AgentFlowPanel compact attention', () => {
  it('compact_attention_before_picker_issue_card_agents', async () => {
    const invoke = async (method: string) => {
      if (method === 'get-running-agents') {
        return {
          kind: 'running-agents',
          choices: [{ workspaceId: 'w7', label: 'Running agent · w7', state: 'running' }],
        }
      }
      if (method === 'get-active-issues') return activeReply('w8', '#7', 'Issue card title')
      return snapshotReply({
        title: 'Summary title',
        summary: { segments: [] },
        queue: [queued('r-1', 'Pending request')],
        pendingTotal: 1,
        agents: [{ role: 'dev-a', label: 'Dev A', state: 'Running' }],
      })
    }
    const panel = await renderPanelWithHost(invoke, { compact: true })

    const texts = panel.texts()
    const summaryAt = texts.indexOf('Summary title')
    const toDecideAt = texts.indexOf('To decide')
    expect(summaryAt).toBeGreaterThanOrEqual(0)
    expect(toDecideAt).toBeGreaterThan(summaryAt)
    for (const text of ['Running agent · w7', 'Issue card title', 'Agents']) {
      expect(texts.indexOf(text)).toBeGreaterThan(toDecideAt)
    }
    await panel.unmount()
  })
})

describe('AgentFlowPanel answer button states', () => {
  it('send_sending_then_disabled_answered', async () => {
    let release!: (reply: unknown) => void
    const invoke = async (method: string) => {
      if (method === 'get-snapshot') {
        return snapshotReply({ steps: [], queue: [queued('r-1', 'Which database?')] })
      }
      return new Promise((resolve) => {
        release = resolve
      })
    }
    const panel = await renderPanel(invoke)
    await panel.changeText('answer-r-1', 'Use Postgres')

    await panel.pressId('send-r-1')

    expect(panel.texts()).toContain('Sending…')
    expect(panel.propsOf('send-r-1').disabled).toBe(true)
    await act(async () => {
      release({ kind: 'answered', delivered: true })
    })
    expect(panel.texts()).not.toContain('Sending…')
    expect(panel.propsOf('send-r-1').disabled).toBe(true)
    await panel.unmount()
  })

  it('blank_answer_not_sent_editable', async () => {
    const calls: string[] = []
    const invoke = async (method: string) => {
      calls.push(method)
      return method === 'get-snapshot'
        ? snapshotReply({ steps: [], queue: [queued('r-1', 'Which database?')] })
        : { kind: 'answered', delivered: true }
    }
    const panel = await renderPanel(invoke)
    await panel.changeText('answer-r-1', '   ')

    await panel.pressId('send-r-1')

    expect(calls).not.toContain('answer-request')
    expect(panel.valueOf('answer-r-1')).toBe('   ')
    expect(panel.propsOf('answer-r-1').editable).not.toBe(false)
    // The refused press must not lock the request.
    await panel.changeText('answer-r-1', 'Use Postgres')
    await panel.pressId('send-r-1')
    expect(calls).toContain('answer-request')
    await panel.unmount()
  })

  it('picked_option_selected', async () => {
    const request = { ...queued('r-1', 'Which database?'), options: ['Option A', 'Option B'] }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [request] }))

    await panel.press('Option B')

    expect(panel.pressablePropsOf('Option B').accessibilityState).toEqual({ selected: true })
    expect(panel.pressablePropsOf('Option A').accessibilityState).toEqual({ selected: false })
    expect(panel.pressableStyleOf('Option B').borderColor).toBe('#08f')
    expect(panel.pressableStyleOf('Option A').borderColor).toBe('#333')
    await panel.unmount()
  })

  it('shows an option as pressed while it is held', async () => {
    const request = { ...queued('r-1', 'Which database?'), options: ['Option A'] }
    const panel = await renderPanel(async () => snapshotReply({ steps: [], queue: [request] }))

    expect(panel.pressableStyleOf('Option A', true).opacity).toBe(0.6)
    expect(panel.pressableStyleOf('Option A').opacity).toBeUndefined()
    await panel.unmount()
  })

  it('draws no side column when a wide plan-less panel has nothing to decide', async () => {
    const panel = await renderPanel(async () => snapshotReply({ issue: null, title: null, steps: [], queue: [] }))

    expect(() => panel.propsOf('side-column')).toThrow()
    await panel.unmount()
  })
})
