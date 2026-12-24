import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { MAX_DECISIONS_PER_STEP, MAX_REPORTS_PER_BUILD, MAX_UNATTACHED_FACTS, buildSnapshot } from './index'
import { summaryOf } from './summary'
import type { SummaryInput, SummaryStep } from './summary'
import type { AgentStatusUnavailable, Snapshot, SnapshotStep } from './index'
import { digestOf } from '../drift'

const now = new Date('2026-10-22T10:38:00Z')
const saturatedWorkerGuardMs = 20_000

const step = (overlay: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 's1',
  title: 'Design',
  role: 'architect',
  status: 'todo',
  origin: 'planned',
  startedAt: null,
  endedAt: null,
  ...overlay,
})

const planText = (...steps: Record<string, unknown>[]): string =>
  JSON.stringify({ issue: '#38', title: 'Core snapshot', steps })

const planOf = (...ids: string[]): string => planText(...ids.map((id) => step({ id })))

const decisionLine = (stepId: string, title: string): string =>
  JSON.stringify({
    at: '2026-10-22T10:00:00Z',
    step: stepId,
    role: 'dev-a',
    kind: 'decision',
    title,
    why: 'because',
    rejected: [],
    confidence: 'high',
  })

const unknownStepError = (file: string, location: number) => ({
  file,
  location,
  field: 'step',
  message: 'is not a step of plan.json',
})

describe('buildSnapshot', () => {
  it('projects a valid plan into its steps without time spent or current step', () => {
    const text = planText(step(), step({ id: 's2', title: 'Build', role: 'dev-a', origin: 'proposed' }))
    expect(buildSnapshot({ plan: text }, now)).toEqual({
      issue: '#38',
      title: 'Core snapshot',
      verdict: '1 decision is waiting for you.',
      summary: {
        segments: ['todo'],
        proposedSteps: '1 proposed step',
        waiting: '1 decision is waiting for you.',
      },
      steps: [
        { id: 's1', title: 'Design', role: 'architect', status: 'todo', origin: 'planned', timeSpent: null, decisions: [], omittedDecisions: 0, facts: [], omittedFacts: 0, ranTool: false },
        { id: 's2', title: 'Build', role: 'dev-a', status: 'todo', origin: 'proposed', timeSpent: null, decisions: [], omittedDecisions: 0, facts: [], omittedFacts: 0, ranTool: false, pendingCount: 1 },
      ],
      currentStepId: null,
      currentAgent: null,
      // The rows themselves are pinned in agents.test.ts.
      agents: expect.any(Array),
      ci: null,
      unattachedFacts: [],
      omittedUnattachedFacts: 0,
      queue: [
        {
          id: `drift:added_step:${digestOf('s2')}`,
          step: 's2',
          role: 'dev-a',
          type: 'added_step',
          text: 'Build',
          options: ['Approve', 'Reject'],
          blocking: false,
          waitingTime: null,
          origin: 'detected',
          stepTitle: 'Build',
        },
      ],
      omittedRequests: 0,
      pendingTotal: 1,
      requestsUnreadable: false,
      errors: [],
    })
  })

  const refused = (message: string, location: string | null = null, field: string | null = null) => ({
    issue: null,
    title: null,
    steps: [],
    currentStepId: null,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    pendingTotal: 0,
    requestsUnreadable: false,
    errors: [{ file: 'plan.json', location, field, message }],
  })

  it.each([
    ['a schema violation', planText(step({ id: 's4', status: 'paused' })), refused('must be one of todo, in_progress, done', 's4', 'status')],
    ['text that is not JSON', '{', refused('is not valid JSON')],
    ['an oversized document', 'x'.repeat(1_048_577), refused('exceeds 1048576 characters')],
  ])('gives the plan error and no steps for %s', (_, text, expected) => {
    expect(buildSnapshot({ plan: text }, now)).toEqual(expected)
  })

  it('plan_less_worktree_snapshot_has_no_steps_and_no_error', () => {
    const snapshot = buildSnapshot({ plan: { unavailable: 'missing' } }, now)
    expect(snapshot.steps).toEqual([])
    expect(snapshot.errors).toEqual([])
  })

  it.each([{ unavailable: 'missing' }, { unavailable: 'unreadable' }] as const)(
    'unreadable_or_planless_plan_gives_null_verdict',
    (plan) => {
      expect(buildSnapshot({ plan }, now).verdict).toBeUndefined()
    },
  )

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', 'exceeds 1048576 characters'],
  ] as const)('gives the %s plan file one error and no steps', (unavailable, message) => {
    expect(buildSnapshot({ plan: { unavailable } }, now)).toEqual(refused(message))
  })

  it('gives a step in progress the time since its start and makes it the current step', () => {
    const text = planText(step({ status: 'in_progress', startedAt: '2026-10-22T10:00:00Z' }))
    const snapshot = buildSnapshot({ plan: text }, now)
    expect(snapshot.steps[0]?.timeSpent).toEqual({ milliseconds: 2_280_000, label: '38 min' })
    expect(snapshot.currentStepId).toBe('s1')
  })

  it('snapshot_derives_step_position_from_the_whole_plan', () => {
    const steps = Array.from({ length: 6 }, (_, index) =>
      step({
        id: `s${index + 1}`,
        status: index === 2 ? 'in_progress' : 'todo',
        origin: index >= 4 ? 'proposed' : 'planned',
        startedAt: index === 2 ? '2026-10-22T10:00:00Z' : null,
      }),
    )
    const snapshot = buildSnapshot({ plan: planText(...steps) }, now)
    expect(snapshot.stepPosition).toBe('Step 3/6')
  })

  it('carries the worktree branch from the files and omits it when none was read', () => {
    const withBranch = buildSnapshot({ plan: planText(step()), worktreeBranch: 'feat/magic-link' }, now)
    expect(withBranch.worktreeBranch).toBe('feat/magic-link')
    expect(withBranch.issue).toBe('#38')
    expect(withBranch.title).toBe('Core snapshot')
    expect(buildSnapshot({ plan: planText(step()) }, now).worktreeBranch).toBeUndefined()
    expect(
      buildSnapshot({ plan: { unavailable: 'missing' }, worktreeBranch: 'feat/planless' }, now).worktreeBranch,
    ).toBe('feat/planless')
    expect(buildSnapshot({ plan: planText(step()), worktreeBranch: null }, now).worktreeBranch).toBeNull()
  })

  describe('the worktree branch trust boundary (#380)', () => {
    it('branch_is_bounded_and_control_free_while_issue_and_title_stay_readable', () => {
      const hostile = `${'x'.repeat(300)}\u0007\u202e\u001b`
      const snapshot = buildSnapshot({ plan: planText(step()), worktreeBranch: hostile }, now)
      expect(Array.from(snapshot.worktreeBranch ?? '')).toHaveLength(200)
      expect(snapshot.worktreeBranch).toBe(`${'x'.repeat(199)}\u2026`)
      expect(snapshot.issue).toBe('#38')
      expect(snapshot.title).toBe('Core snapshot')
    })

    it.each([
      ['C0 and C1 controls', '\u0000\u0007\u001f\u007f\u0085'],
      ['bidi and zero-width marks', '\u202e\u061c\u200b\u200e\ufeff'],
      ['line separators and tag characters', '\u2028\u2029\u{e0001}'],
    ])('strips %s from the branch', (_label, unsafe) => {
      const snapshot = buildSnapshot({ plan: planText(step()), worktreeBranch: `feat/${unsafe}magic-link` }, now)
      expect(snapshot.worktreeBranch).toBe('feat/magic-link')
    })

    it('bounds the branch to 200 code points without splitting a code point', () => {
      const exact = buildSnapshot({ plan: planText(step()), worktreeBranch: 'x'.repeat(200) }, now)
      expect(exact.worktreeBranch).toBe('x'.repeat(200))
      const over = buildSnapshot({ plan: planText(step()), worktreeBranch: 'x'.repeat(201) }, now)
      expect(over.worktreeBranch).toBe(`${'x'.repeat(199)}\u2026`)
      const emoji = '\u{1f600}'
      const astral = buildSnapshot({ plan: planText(step()), worktreeBranch: emoji.repeat(201) }, now)
      expect(astral.worktreeBranch).toBe(`${emoji.repeat(199)}\u2026`)
    })

    it.each([
      ['an empty string', ''],
      ['only control characters', '\u0000\u202e\u0007'],
      ['no branch', null],
    ])('gives a null branch for %s', (_label, worktreeBranch) => {
      const snapshot = buildSnapshot({ plan: planText(step()), worktreeBranch }, now)
      expect(snapshot.worktreeBranch).toBeNull()
    })
  })

  it('gives a done step the time between its start and its end and no current step', () => {
    const text = planText(
      step({ status: 'done', startedAt: '2026-10-22T09:00:00Z', endedAt: '2026-10-22T10:15:00Z' }),
    )
    const snapshot = buildSnapshot({ plan: text }, now)
    expect(snapshot.steps[0]?.timeSpent).toEqual({ milliseconds: 4_500_000, label: '1 h 15 min' })
    expect(snapshot.currentStepId).toBeNull()
  })

  const doneAfter = (seconds: number): string =>
    planText(
      step({
        status: 'done',
        startedAt: '2026-10-22T09:00:00Z',
        endedAt: new Date(Date.parse('2026-10-22T09:00:00Z') + seconds * 1000).toISOString(),
      }),
    )

  it.each([
    [0, '< 1 min'],
    [59, '< 1 min'],
    [60, '1 min'],
    [38 * 60 + 59, '38 min'],
    [59 * 60, '59 min'],
    [3599, '59 min'],
    [3600, '1 h'],
    [3660, '1 h 1 min'],
    [4500, '1 h 15 min'],
    [7200, '2 h'],
    [26 * 3600 + 5 * 60, '26 h 5 min'],
  ])('labels %i seconds spent as %s', (seconds, label) => {
    const [first] = buildSnapshot({ plan: doneAfter(seconds) }, now).steps
    expect(first?.timeSpent).toEqual({ milliseconds: seconds * 1000, label })
  })

  const spentOf = (text: string, at: Date = now) => buildSnapshot({ plan: text }, at).steps[0]?.timeSpent

  const inProgress = (overlay: Record<string, unknown>): Record<string, unknown> =>
    step({ status: 'in_progress', startedAt: '2026-10-22T10:00:00Z', ...overlay })

  const finished = (overlay: Record<string, unknown>): Record<string, unknown> =>
    step({
      status: 'done',
      startedAt: '2026-10-22T09:00:00Z',
      endedAt: '2026-10-22T10:15:00Z',
      ...overlay,
    })

  it.each([
    ['Z', '2026-10-22T10:00:00Z'],
    ['a positive offset', '2026-10-22T12:00:00+02:00'],
    ['a negative offset', '2026-10-22T05:00:00-05:00'],
  ])('reads an instant written with %s', (_, startedAt) => {
    expect(spentOf(planText(inProgress({ startedAt })))?.label).toBe('38 min')
  })

  it.each([
    ['no start', null],
    ['an unparseable start', 'yesterday evening'],
    ['an offset-less start', '2026-10-22T10:00:00'],
    ['an impossible date', '2026-13-45T10:00:00Z'],
    ['an offset followed by more text', 'Thu Oct 22 2026 10:00:00 GMT+02:00 (CEST)'],
    ['a legacy date format ending in an offset', 'Thu Oct 22 2026 10:00:00 GMT+02:00'],
    ['a padded legacy date over 40 characters', `Thu Oct 22 2026 10:00:00${' '.repeat(40)}GMT+02:00`],
    ['text before an ISO instant', 'Thu Oct 22 2026 10:00:00 GMT (2026-10-22T10:00:00Z'],
    ['a start after now', '2026-10-22T10:39:00Z'],
  ])('gives a step in progress no time for %s', (_, startedAt) => {
    expect(spentOf(planText(inProgress({ startedAt })))).toBeNull()
  })

  it.each([
    ['minutes only', '2026-10-22T10:00Z'],
    ['nine fractional digits', '2026-10-22T10:00:00.000000000Z'],
  ])('reads an instant with %s', (_, startedAt) => {
    expect(spentOf(planText(inProgress({ startedAt })))?.label).toBe('38 min')
  })

  it('gives no time to an instant with more than nine fractional digits', () => {
    const startedAt = '2026-10-22T10:00:00.0000000000Z'
    expect(spentOf(planText(inProgress({ startedAt })))).toBeNull()
  })

  const shortStart = '2026-10-22T10:00:00Z'
  const adversarialStart = `${'a'.repeat(450_000)}Z`

  const manyStepsAfter = (bigStart: string, titlePadding: string): string =>
    JSON.stringify({
      issue: '#38',
      title: `Core snapshot${titlePadding}`,
      steps: [
        inProgress({ id: 'big', startedAt: bigStart }),
        ...Array.from({ length: 4000 }, (_, index) => inProgress({ id: `s${index}`, startedAt: null })),
      ],
    })

  const millisecondsToBuild = (text: string): number => {
    const began = performance.now()
    buildSnapshot({ plan: text }, now)
    return performance.now() - began
  }

  const interleavedMinimums = (adversarial: string, baseline: string) => {
    millisecondsToBuild(baseline)
    millisecondsToBuild(adversarial)
    let quickestAdversarial = Infinity
    let quickestBaseline = Infinity
    for (let round = 0; round < 3; round += 1) {
      quickestAdversarial = Math.min(quickestAdversarial, millisecondsToBuild(adversarial))
      quickestBaseline = Math.min(quickestBaseline, millisecondsToBuild(baseline))
    }
    return { adversarial: quickestAdversarial, baseline: quickestBaseline }
  }

  it(
    'costs no more than a same-size plan with a short start when an early start is huge and many steps follow',
    { timeout: saturatedWorkerGuardMs },
    () => {
      const adversarial = manyStepsAfter(adversarialStart, '')
      const baseline = manyStepsAfter(shortStart, 'a'.repeat(adversarialStart.length - shortStart.length))
      expect(adversarial.length).toBe(baseline.length)
      expect(adversarial.length).toBeLessThan(1_048_576)
      const quickest = interleavedMinimums(adversarial, baseline)
      expect(quickest.adversarial).toBeLessThan(quickest.baseline * 5)
      const snapshot = buildSnapshot({ plan: adversarial }, now)
      expect(snapshot.errors).toEqual([])
      expect(snapshot.currentStepId).toBe('big')
    },
  )

  it.each([
    ['no start', { startedAt: null }],
    ['no end', { endedAt: null }],
    ['no end and a start before 1970', { startedAt: '1969-12-31T23:00:00Z', endedAt: null }],
    ['an unparseable end', { endedAt: 'later' }],
    ['an offset-less end', { endedAt: '2026-10-22T10:15:00' }],
    ['an offset-less start', { startedAt: '2026-10-22T09:00:00' }],
    ['an end before its start', { startedAt: '2026-10-22T10:15:00Z', endedAt: '2026-10-22T09:00:00Z' }],
  ])('gives a done step no time for %s', (_, overlay) => {
    expect(spentOf(planText(finished(overlay)))).toBeNull()
  })

  it('gives a step still to do no time even when it carries instants', () => {
    const text = planText(
      step({ startedAt: '2026-10-22T09:00:00Z', endedAt: '2026-10-22T10:15:00Z' }),
    )
    expect(spentOf(text)).toBeNull()
  })

  it('gives a step in progress no time when the clock is invalid, yet keeps it current', () => {
    const snapshot = buildSnapshot({ plan: planText(inProgress({})) }, new Date(Number.NaN))
    expect(snapshot.steps[0]?.timeSpent).toBeNull()
    expect(snapshot.currentStepId).toBe('s1')
  })

  const currentOf = (...steps: Record<string, unknown>[]): string | null =>
    buildSnapshot({ plan: planText(...steps) }, now).currentStepId

  it('has no current step when none is in progress', () => {
    const text = planText(finished({ id: 'a' }), step({ id: 'b' }))
    const snapshot = buildSnapshot({ plan: text }, now)
    expect(snapshot.errors).toEqual([])
    expect(snapshot.steps.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(snapshot.currentStepId).toBeNull()
  })

  it.each([
    ['after an earlier one', '2026-10-22T09:00:00Z', '2026-10-22T10:00:00Z', 'b'],
    ['before an earlier one', '2026-10-22T10:00:00Z', '2026-10-22T09:00:00Z', 'a'],
  ])('makes the in-progress step with the latest start current when it comes %s', (_, firstStart, secondStart, expected) => {
    const current = currentOf(
      inProgress({ id: 'a', startedAt: firstStart }),
      inProgress({ id: 'b', startedAt: secondStart }),
    )
    expect(current).toBe(expected)
  })

  it('makes the first of two in-progress steps starting together current', () => {
    expect(currentOf(inProgress({ id: 'a' }), inProgress({ id: 'b' }))).toBe('a')
  })

  it.each([
    ['after one without a start', [{ id: 'a', startedAt: null }, { id: 'b' }], 'b'],
    ['before one without a start', [{ id: 'a' }, { id: 'b', startedAt: null }], 'a'],
    ['two without a start', [{ id: 'a', startedAt: null }, { id: 'b', startedAt: null }], 'a'],
  ])('picks the right current step with %s', (_, overlays, expected) => {
    expect(currentOf(...overlays.map(inProgress))).toBe(expected)
  })

  const agentOf = (text: string, status?: string): Snapshot['currentAgent'] =>
    buildSnapshot({ plan: text }, now, status).currentAgent

  it.each([
    ['running', 'running'],
    ['idle', 'stopped'],
    ['paused', 'unknown'],
    ['', 'unknown'],
  ])('reports the role of the current step with the display state of the host status "%s"', (status, state) => {
    expect(agentOf(planText(inProgress({ role: 'dev-a' })), status)).toEqual({ role: 'dev-a', state })
  })

  it.each([
    ['after an earlier one', '2026-10-22T09:00:00Z', '2026-10-22T10:00:00Z', 'dev-a'],
    ['before an earlier one', '2026-10-22T10:00:00Z', '2026-10-22T09:00:00Z', 'architect'],
  ])('reports the role of the in-progress step with the latest start when it comes %s', (_, firstStart, secondStart, expectedRole) => {
    const text = planText(
      finished({ id: 'c', role: 'qa' }),
      inProgress({ id: 'a', role: 'architect', startedAt: firstStart }),
      inProgress({ id: 'b', role: 'dev-a', startedAt: secondStart }),
    )
    const snapshot = buildSnapshot({ plan: text }, now, 'running')
    const currentStep = snapshot.steps.find(({ id }) => id === snapshot.currentStepId)
    expect(snapshot.currentAgent).toEqual({ role: expectedRole, state: 'running' })
    expect(snapshot.currentAgent?.role).toBe(currentStep?.role)
  })

  it.each([
    ['no host status is given', planText(inProgress({})), undefined],
    ['no step is in progress', planText(step(), finished({ id: 'b' })), 'running'],
    ['the plan is unusable', '{', 'running'],
  ])('has no current agent when %s', (_, text, status) => {
    expect(agentOf(text, status)).toBeNull()
  })

  it('has no current agent when the plan file is unavailable', () => {
    expect(buildSnapshot({ plan: { unavailable: 'missing' } }, now, 'running').currentAgent).toBeNull()
  })

  it('never carries the raw host status', () => {
    const snapshot = buildSnapshot({ plan: planText(inProgress({})) }, now, 'sentinel-raw-status')
    expect(JSON.stringify(snapshot)).not.toContain('sentinel-raw-status')
  })

  describe('when the host agent status cannot be read', () => {
    const hostError = { file: 'agent-state', location: null, field: null, message: 'cannot be read from the host' }
    const unavailable: AgentStatusUnavailable = { unavailable: 'host-error' }

    it('keeps the steps, drops the current agent and adds the one error last', () => {
      const text = planText(inProgress({ role: 'dev-a' }))
      const withoutAgent = buildSnapshot({ plan: text }, now)
      const snapshot = buildSnapshot({ plan: text }, now, unavailable)
      expect(snapshot).toEqual({ ...withoutAgent, currentAgent: null, errors: [hostError] })
      expect(snapshot.currentStepId).toBe('s1')
    })

    it('puts the error after the decisions errors', () => {
      const snapshot = buildSnapshot(
        { plan: planText(inProgress({})), decisions: { unavailable: 'unreadable' } },
        now,
        unavailable,
      )
      expect(snapshot.errors).toEqual([
        { file: 'decisions.jsonl', location: null, field: null, message: 'cannot be read' },
        hostError,
      ])
    })

    it('puts the error after the plan error when the plan is unusable', () => {
      const snapshot = buildSnapshot({ plan: '{' }, now, unavailable)
      expect(snapshot.errors).toEqual([
        { file: 'plan.json', location: null, field: null, message: 'is not valid JSON' },
        hostError,
      ])
      expect(snapshot.currentAgent).toBeNull()
      expect(snapshot.steps).toEqual([])
    })

    it('puts the error after the error of an unavailable plan file', () => {
      const snapshot = buildSnapshot({ plan: { unavailable: 'unreadable' } }, now, unavailable)
      expect(snapshot.errors).toEqual([
        { file: 'plan.json', location: null, field: null, message: 'cannot be read' },
        hostError,
      ])
    })

    it.each([
      ['an empty object', {}],
      ['an object with another code', { unavailable: 'x' }],
      ['an object with an inherited member name', { unavailable: 'toString' }],
    ])('maps %s as an unknown host status, with no error', (_, status) => {
      const snapshot = buildSnapshot({ plan: planText(inProgress({})) }, now, status as unknown as string)
      expect(snapshot.currentAgent).toEqual({ role: 'architect', state: 'unknown' })
      expect(snapshot.errors).toEqual([])
    })

    it('still maps a runtime null as an unknown host status', () => {
      const snapshot = buildSnapshot({ plan: planText(inProgress({})) }, now, null as unknown as string)
      expect(snapshot.currentAgent).toEqual({ role: 'architect', state: 'unknown' })
      expect(snapshot.errors).toEqual([])
    })
  })

  it.each([
    ['__proto__', '__proto__'],
    ['constructor', 'constructor'],
    ['toString', 'toString'],
    ['a NUL character', '\u0000'],
    ['100000 characters', 'x'.repeat(100_000)],
  ])(
    'builds a snapshot for the host status of %s without throwing',
    (_, status) => {
      expect(agentOf(planText(inProgress({})), status)).toEqual({ role: 'architect', state: 'unknown' })
    },
  )

  it('carries no estimate or budget field', () => {
    expectTypeOf<keyof Snapshot>().toEqualTypeOf<
      | 'issue'
      | 'title'
      | 'worktreeBranch'
      | 'verdict'
      | 'summary'
      | 'scenarios'
      | 'steps'
      | 'stepSource'
      | 'currentStepId'
      | 'stepPosition'
      | 'currentAgent'
      | 'agents'
      | 'ci'
      | 'unattachedFacts'
      | 'omittedUnattachedFacts'
      | 'queue'
      | 'omittedRequests'
      | 'pendingTotal'
      | 'requestsUnreadable'
      | 'errors'
    >()
    expectTypeOf<keyof SnapshotStep>().toEqualTypeOf<
      'id' | 'title' | 'role' | 'status' | 'origin' | 'timeSpent' | 'decisions' | 'omittedDecisions' | 'facts' | 'omittedFacts' | 'ranTool' | 'looping' | 'pendingCount'
    >()
  })

  const line = (overlay: Record<string, unknown> = {}): string =>
    JSON.stringify({
      at: '2026-10-22T10:00:00Z',
      step: 's1',
      role: 'dev-a',
      model: 'm',
      kind: 'decision',
      title: 'Use a Map',
      why: 'safe keys',
      rejected: ['object'],
      confidence: 'high',
      ...overlay,
    })

  const decisionsOf = (text: string, ...steps: Record<string, unknown>[]) =>
    buildSnapshot({ plan: planText(...(steps.length === 0 ? [step()] : steps)), decisions: text }, now)

  const mapDecision = {
    title: 'Use a Map',
    why: 'safe keys',
    rejected: ['object'],
    role: 'dev-a',
    model: 'm',
    kind: 'decision',
    confidence: 'high',
    at: null,
  }

  it('gives each step its own decisions with exactly the eight fields', () => {
    const text = [line(), line({ step: 's2', title: 'Other', why: 'w', rejected: [], role: 'dev-b', confidence: 'low' })].join('\n')
    const snapshot = decisionsOf(text, step(), step({ id: 's2' }))
    expect(snapshot.errors).toEqual([])
    expect(snapshot.steps[0]?.decisions).toEqual([mapDecision])
    expect(snapshot.steps[1]?.decisions).toEqual([
      { title: 'Other', why: 'w', rejected: [], role: 'dev-b', model: 'm', kind: 'decision', confidence: 'low', at: null },
    ])
  })

  it('keeps file order and only the decisions of the step, whatever interleaving', () => {
    const text = [
      line({ title: 'a' }),
      line({ step: 's2', title: 'x' }),
      line({ title: 'b' }),
      line({ step: 's2', title: 'y' }),
    ].join('\n')
    const snapshot = decisionsOf(text, step(), step({ id: 's2' }))
    expect(snapshot.steps[0]?.decisions.map(({ title }) => title)).toEqual(['a', 'b'])
    expect(snapshot.steps[1]?.decisions.map(({ title }) => title)).toEqual(['x', 'y'])
  })

  it('gives a step without any decision an empty list', () => {
    const snapshot = decisionsOf(line(), step(), step({ id: 's2' }))
    expect(snapshot.steps[1]?.decisions).toEqual([])
  })

  const manyLines = (count: number, overlay: Record<string, unknown> = {}): string[] =>
    Array.from({ length: count }, (_, index) => line({ title: `d${index}`, ...overlay }))

  const titlesOf = (snapshot: Snapshot, index = 0): string[] =>
    snapshot.steps[index]?.decisions.map(({ title }) => title) ?? []

  it.each([0, 1, MAX_DECISIONS_PER_STEP - 1, MAX_DECISIONS_PER_STEP])(
    'lists all %i decisions of a step at or under the cap and omits none',
    (count) => {
      const snapshot = decisionsOf(manyLines(count).join('\n'))
      expect(titlesOf(snapshot)).toEqual(manyLines(count).map((_, index) => `d${index}`))
      expect(snapshot.steps[0]?.omittedDecisions).toBe(0)
      expect(snapshot.errors).toEqual([])
    },
  )

  it.each([1, 2, MAX_DECISIONS_PER_STEP])(
    'keeps the first decisions up to the cap in file order and counts the %i left out',
    (extra) => {
      const snapshot = decisionsOf(manyLines(MAX_DECISIONS_PER_STEP + extra).join('\n'))
      expect(titlesOf(snapshot)).toEqual(Array.from({ length: MAX_DECISIONS_PER_STEP }, (_, index) => `d${index}`))
      expect(snapshot.steps[0]?.omittedDecisions).toBe(extra)
      expect(snapshot.errors).toEqual([])
    },
  )

  it('caps a step at 50 decisions and counts the one left out', () => {
    const snapshot = decisionsOf(manyLines(51).join('\n'))
    expect(snapshot.steps[0]?.decisions).toHaveLength(50)
    expect(snapshot.steps[0]?.omittedDecisions).toBe(1)
  })

  it('applies the cap to each step on its own, whatever interleaving', () => {
    const over = manyLines(MAX_DECISIONS_PER_STEP + 2)
    const other = manyLines(3, { step: 's2' })
    const text = [...over.slice(0, 10), ...other.slice(0, 1), ...over.slice(10), ...other.slice(1)].join('\n')
    const snapshot = decisionsOf(text, step(), step({ id: 's2' }))
    expect(snapshot.steps[0]?.decisions).toHaveLength(MAX_DECISIONS_PER_STEP)
    expect(snapshot.steps[0]?.omittedDecisions).toBe(2)
    expect(titlesOf(snapshot, 1)).toEqual(['d0', 'd1', 'd2'])
    expect(snapshot.steps[1]?.omittedDecisions).toBe(0)
  })

  it('counts omitted decisions per step when several steps overflow', () => {
    const text = [...manyLines(MAX_DECISIONS_PER_STEP + 1), ...manyLines(MAX_DECISIONS_PER_STEP + 4, { step: 's2' })].join('\n')
    const snapshot = decisionsOf(text, step(), step({ id: 's2' }))
    expect(snapshot.steps.map(({ omittedDecisions }) => omittedDecisions)).toEqual([1, 4])
  })

  it('reports no omitted decisions when the decisions file is unavailable', () => {
    const snapshot = buildSnapshot({ plan: planText(step()), decisions: { unavailable: 'unreadable' } }, now)
    expect(snapshot.steps[0]?.omittedDecisions).toBe(0)
  })

  it('groups the valid lines and reports the malformed one with its line number', () => {
    const text = [line({ title: 'a' }), line({ title: 'b' }), '{oops', line({ title: 'c' })].join('\n')
    const snapshot = decisionsOf(text)
    expect(snapshot.steps[0]?.decisions.map(({ title }) => title)).toEqual(['a', 'b', 'c'])
    expect(snapshot.errors).toEqual([
      { file: 'decisions.jsonl', location: 3, field: null, message: 'is not valid JSON' },
    ])
  })

  it('names the field of a schema-invalid line and still builds', () => {
    const snapshot = decisionsOf([line(), line({ confidence: 'certain' })].join('\n'))
    expect(snapshot.steps[0]?.decisions).toHaveLength(1)
    expect(snapshot.errors).toEqual([
      { file: 'decisions.jsonl', location: 2, field: 'confidence', message: 'must be one of high, medium, low' },
    ])
  })

  it('copies rejected, defaults an absent one to empty and hides step', () => {
    const { rejected: _, ...withoutRejected } = JSON.parse(line()) as Record<string, unknown>
    const snapshot = decisionsOf([JSON.stringify(withoutRejected), line()].join('\n'))
    const [first, second] = snapshot.steps[0]?.decisions ?? []
    expect(first).toEqual({ ...mapDecision, rejected: [] })
    expect(second).toEqual(mapDecision)
    expect(Object.keys(second ?? {}).sort()).toEqual(['at', 'confidence', 'kind', 'model', 'rejected', 'role', 'title', 'why'])
  })

  it.each(['decision', 'step_event', 'question', 'deviation'])('counts a %s line as a decision', (kind) => {
    expect(decisionsOf(line({ kind })).steps[0]?.decisions).toHaveLength(1)
  })

  it.each(['decision', 'step_event', 'question', 'deviation'] as const)(
    'core_carries_the_kind_of_each_decision_line_for_all_four_kinds',
    (kind) => {
      expect(decisionsOf(line({ kind })).steps[0]?.decisions[0]).toHaveProperty('kind', kind)
    },
  )

  it('core_keeps_the_role_of_the_line_beside_its_kind', () => {
    const decision = decisionsOf(line({ kind: 'question', role: 'dev-b' })).steps[0]?.decisions[0]
    expect(decision).toMatchObject({ kind: 'question', role: 'dev-b' })
  })

  it('core_carries_the_model_of_the_line', () => {
    const decision = decisionsOf(line({ model: 'sonnet' })).steps[0]?.decisions[0]
    expect(decision).toHaveProperty('model', 'sonnet')
  })

  it('core_gives_null_model_when_the_line_names_none', () => {
    const decision = decisionsOf(line({ model: undefined })).steps[0]?.decisions[0]
    expect(decision).toHaveProperty('model', null)
  })

  it.each([
    ['2026-11-07T14:01:44Z', 0, '14:01'],
    ['2026-11-07T14:01:44Z', 120, '16:01'],
    ['2026-11-07T14:01:44Z', -300, '09:01'],
    ['2026-11-07T14:01:44Z', 330, '19:31'],
    ['2026-11-07T23:30:00Z', 600, '09:30'],
  ])('core_shows_local_hh_mm_for_the_offset_of_the_entry_instant', (at, offset, shown) => {
    const snapshot = buildSnapshot(
      { plan: planText(step()), decisions: line({ at }), offsetMinutesAt: () => offset },
      now,
    )
    expect(snapshot.steps[0]?.decisions[0]?.at).toBe(shown)
  })

  it('core_asks_the_offset_for_each_entry_own_instant', () => {
    const asked: number[] = []
    const winter = '2026-01-15T10:00:00Z'
    const summer = '2026-07-15T10:00:00Z'
    const offsetMinutesAt = (instant: number) => {
      asked.push(instant)
      return instant === Date.parse(summer) ? 120 : 60
    }
    const snapshot = buildSnapshot(
      {
        plan: planText(step()),
        decisions: [line({ at: winter, title: 'winter' }), line({ at: summer, title: 'summer' })].join('\n'),
        offsetMinutesAt,
      },
      now,
    )
    expect(asked).toEqual([Date.parse(winter), Date.parse(summer)])
    expect(snapshot.steps[0]?.decisions.map(({ at }) => at)).toEqual(['11:00', '12:00'])
  })

  it.each([
    ['an offset-less instant', '2026-11-07T14:01:44'],
    ['a date without a time', '2026-11-07'],
    ['text after the instant', '2026-11-07T14:01:44Z trailing'],
    ['a legacy date format', 'Thu Oct 22 2026 10:00:00 GMT+02:00'],
    ['plain prose', 'yesterday'],
  ])('core_gives_no_time_when_at_is_not_a_whole_instant: %s', (_, at) => {
    const snapshot = buildSnapshot(
      { plan: planText(step()), decisions: line({ at }), offsetMinutesAt: () => 120 },
      now,
    )
    expect(snapshot.steps[0]?.decisions[0]?.at).toBeNull()
  })

  it('core_gives_no_time_without_an_offset_source', () => {
    const snapshot = buildSnapshot(
      { plan: planText(step()), decisions: line({ at: '2026-11-07T14:01:44Z' }) },
      now,
    )
    expect(snapshot.steps[0]?.decisions[0]?.at).toBeNull()
  })

  it.each([
    ['a fractional offset', 90.5],
    ['an offset over a day', 1441],
    ['a negative offset under minus a day', -1441],
    ['a NaN offset', Number.NaN],
    ['an infinite offset', Number.POSITIVE_INFINITY],
  ])('core_gives_no_time_for_a_non_integer_or_over_a_day_offset: %s', (_, offset) => {
    const snapshot = buildSnapshot(
      { plan: planText(step()), decisions: line({ at: '2026-11-07T14:01:44Z' }), offsetMinutesAt: () => offset },
      now,
    )
    expect(snapshot.steps[0]?.decisions[0]?.at).toBeNull()
  })

  it.each([1440, -1440])('core_keeps_a_whole_day_offset_within_bounds', (offset) => {
    const snapshot = buildSnapshot(
      { plan: planText(step()), decisions: line({ at: '2026-11-07T14:01:44Z' }), offsetMinutesAt: () => offset },
      now,
    )
    expect(snapshot.steps[0]?.decisions[0]?.at).toBe('14:01')
  })

  it('declares a fact for every kept decision with the decisions file as its source', () => {
    const snapshot = decisionsOf(line(), step(), step({ id: 's2' }))
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'declared', source: 'decisions.jsonl', label: 'Use a Map' },
    ])
    expect(snapshot.steps[1]?.facts).toEqual([])
  })

  it('keeps the declared facts mirroring the capped decisions of a step', () => {
    const snapshot = decisionsOf(manyLines(MAX_DECISIONS_PER_STEP + 1).join('\n'))
    expect(snapshot.steps[0]?.decisions).toHaveLength(MAX_DECISIONS_PER_STEP)
    expect(snapshot.steps[0]?.facts).toEqual(
      manyLines(MAX_DECISIONS_PER_STEP).map((_, index) => ({ origin: 'declared', source: 'decisions.jsonl', label: `d${index}` })),
    )
  })

  it('declares a fact for every line around a malformed one', () => {
    const snapshot = decisionsOf([line({ title: 'a' }), '{oops', line({ title: 'b' })].join('\n'))
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'declared', source: 'decisions.jsonl', label: 'a' },
      { origin: 'declared', source: 'decisions.jsonl', label: 'b' },
    ])
    expect(snapshot.errors).toEqual([
      { file: 'decisions.jsonl', location: 2, field: null, message: 'is not valid JSON' },
    ])
  })

  it.each(['decision', 'step_event', 'question', 'deviation'])('counts a %s line as a declared fact', (kind) => {
    expect(decisionsOf(line({ kind })).steps[0]?.facts).toEqual([
      { origin: 'declared', source: 'decisions.jsonl', label: 'Use a Map' },
    ])
  })

  it.each([
    ['absent', undefined],
    ['missing', { unavailable: 'missing' }],
    ['unreadable', { unavailable: 'unreadable' }],
  ] as const)('declares no fact when the decisions file is %s', (_, decisions) => {
    expect(buildSnapshot({ plan: planText(step()), decisions }, now).steps[0]?.facts).toEqual([])
  })

  it('builds no step when the plan is unusable', () => {
    expect(buildSnapshot({ plan: '{', decisions: line() }, now).steps).toEqual([])
  })

  it('excludes an orphan decision from every step and reports its line', () => {
    const snapshot = decisionsOf([line(), line({ step: 'ghost' })].join('\n'))
    expect(snapshot.steps[0]?.decisions).toHaveLength(1)
    expect(snapshot.errors).toEqual([
      { file: 'decisions.jsonl', location: 2, field: 'step', message: 'is not a step of plan.json' },
    ])
  })

  it('caps the orphan errors on their own with a marker', () => {
    const text = Array.from({ length: 101 }, () => line({ step: 'ghost' })).join('\n')
    const { errors } = decisionsOf(text)
    expect(errors).toHaveLength(101)
    expect(errors[99]).toEqual({ file: 'decisions.jsonl', location: 100, field: 'step', message: 'is not a step of plan.json' })
    expect(errors[100]).toEqual({
      file: 'decisions.jsonl',
      location: null,
      field: null,
      message: 'too many errors, only the first 100 are shown',
    })
  })

  it('caps the orphan errors apart from the read errors', () => {
    const orphans = Array.from({ length: 101 }, () => line({ step: 'ghost' }))
    const { errors } = decisionsOf(['{oops', ...orphans].join('\n'))
    expect(errors).toHaveLength(102)
    expect(errors[0]).toEqual({ file: 'decisions.jsonl', location: 1, field: null, message: 'is not valid JSON' })
    expect(errors[100]).toEqual({ file: 'decisions.jsonl', location: 101, field: 'step', message: 'is not a step of plan.json' })
    expect(errors[101]).toEqual({
      file: 'decisions.jsonl',
      location: null,
      field: null,
      message: 'too many errors, only the first 100 are shown',
    })
  })

  it('lists read errors before orphan errors', () => {
    const { errors } = decisionsOf([line({ step: 'ghost' }), '{'].join('\n'))
    expect(errors.map(({ location }) => location)).toEqual([2, 1])
  })

  it.each([
    ['absent', undefined],
    ['missing', { unavailable: 'missing' }],
  ] as const)('reports nothing when the decisions file is %s', (_, decisions) => {
    const snapshot = buildSnapshot({ plan: planText(step()), decisions }, now)
    expect(snapshot.errors).toEqual([])
    expect(snapshot.steps[0]?.decisions).toEqual([])
  })

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', 'exceeds 1048576 characters'],
  ] as const)('keeps the steps and reports one error when the decisions file is %s', (unavailable, message) => {
    const snapshot = buildSnapshot({ plan: planText(step()), decisions: { unavailable } }, now)
    expect(snapshot.steps).toHaveLength(1)
    expect(snapshot.steps[0]?.decisions).toEqual([])
    expect(snapshot.errors).toEqual([{ file: 'decisions.jsonl', location: null, field: null, message }])
  })

  it('reads no decisions when the plan is unusable', () => {
    const snapshot = buildSnapshot({ plan: '{', decisions: '{' }, now)
    expect(snapshot.steps).toEqual([])
    expect(snapshot.errors).toEqual([
      { file: 'plan.json', location: null, field: null, message: 'is not valid JSON' },
    ])
  })

  it('groups under step ids that are Object.prototype names', () => {
    const text = [line({ step: '__proto__', title: 'p' }), line({ step: 'constructor', title: 'c' })].join('\n')
    const snapshot = decisionsOf(text, step({ id: '__proto__' }), step({ id: 'constructor' }))
    expect(snapshot.errors).toEqual([])
    expect(snapshot.steps[0]?.decisions.map(({ title }) => title)).toEqual(['p'])
    expect(snapshot.steps[1]?.decisions.map(({ title }) => title)).toEqual(['c'])
  })

  it('reports an orphan line whose step is an Object.prototype name instead of throwing', () => {
    const text = [line(), line({ step: 'toString' }), line({ step: '__proto__' })].join('\n')
    const snapshot = decisionsOf(text)
    expect(snapshot.steps[0]?.decisions).toEqual([mapDecision])
    expect(snapshot.errors).toEqual([
      { file: 'decisions.jsonl', location: 2, field: 'step', message: 'is not a step of plan.json' },
      { file: 'decisions.jsonl', location: 3, field: 'step', message: 'is not a step of plan.json' },
    ])
  })
})

describe('buildSnapshot with test reports', () => {
  const vitestReport = (stepId: string, total: number, passed: number) => ({
    step: stepId,
    text: JSON.stringify({ numTotalTests: total, numPassedTests: passed, numFailedTestSuites: passed === total ? 0 : 1 }),
  })

  const cucumberReport = (stepId: string, ...statuses: string[]) => ({
    step: stepId,
    text: JSON.stringify([{ elements: statuses.map((status) => ({ steps: [{ result: { status } }] })) }]),
  })

  const stepNotInPlan = (location: number) => unknownStepError('test-report', location)

  it('attaches a verified fact labeled with the passed and total counts to its step only', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), testReports: [vitestReport('s2', 5, 3)] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect(snapshot.steps[1]?.facts).toEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
    expect(snapshot.errors).toEqual([])
  })

  it('labels a cucumber-js report with its source and scenario counts', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: [cucumberReport('s1', 'passed', 'failed', 'passed')] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([{ origin: 'verified', source: 'cucumber-js', label: '2 of 3 passed' }])
  })

  it('lists the declared facts of a step first, then its verified facts in input order', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: [decisionLine('s1', 'a'), decisionLine('s1', 'b')].join('\n'),
        testReports: [cucumberReport('s1', 'passed'), vitestReport('s1', 2, 1)],
      },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'declared', source: 'decisions.jsonl', label: 'a' },
      { origin: 'declared', source: 'decisions.jsonl', label: 'b' },
      { origin: 'verified', source: 'cucumber-js', label: '1 of 1 passed' },
      { origin: 'verified', source: 'vitest', label: '1 of 2 passed' },
    ])
  })

  it('builds the same snapshot whether the reports are absent or empty', () => {
    const files = { plan: planOf('s1'), decisions: decisionLine('s1', 'a') }
    expect(buildSnapshot({ ...files, testReports: [] }, now)).toEqual(buildSnapshot(files, now))
  })

  it('adds an error at the report position and no fact when its step is not in the plan', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: [vitestReport('s1', 1, 1), vitestReport('s9', 5, 5)] }, now)
    expect(snapshot.steps[0]?.facts).toHaveLength(1)
    expect(snapshot.errors).toEqual([stepNotInPlan(2)])
  })

  it('reports an unmatched malformed report as an unmatched step only', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: [{ step: 's9', text: '{' }] }, now)
    expect(snapshot.errors).toEqual([stepNotInPlan(1)])
  })

  it('reports a report whose step is an Object.prototype name instead of throwing', () => {
    const reports = [vitestReport('toString', 1, 1), vitestReport('__proto__', 1, 1)]
    const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: reports }, now)
    expect(snapshot.errors).toEqual([stepNotInPlan(1), stepNotInPlan(2)])
  })

  it('attaches a report to a step whose id is an Object.prototype name', () => {
    const snapshot = buildSnapshot({ plan: planOf('__proto__'), testReports: [vitestReport('__proto__', 1, 1)] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([{ origin: 'verified', source: 'vitest', label: '1 of 1 passed' }])
    expect(snapshot.errors).toEqual([])
  })

  it.each([
    ['text that is not JSON', '{', 'is not valid JSON'],
    ['a document of an unknown shape', '[null]', 'is not a vitest or cucumber-js JSON report'],
    ['an oversized text', ' '.repeat(1_048_577), 'exceeds 1048576 characters'],
  ])('adds one error and keeps every other fact for %s', (_, text, message) => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1', 's2'),
        decisions: decisionLine('s1', 'a'),
        testReports: [vitestReport('s2', 1, 1), { step: 's1', text }],
      },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([{ origin: 'declared', source: 'decisions.jsonl', label: 'a' }])
    expect(snapshot.steps[1]?.facts).toEqual([{ origin: 'verified', source: 'vitest', label: '1 of 1 passed' }])
    expect(snapshot.errors).toEqual([{ file: 'test-report', location: 2, field: null, message }])
  })

  it('caps the report errors and says so', () => {
    const reports = Array.from({ length: 101 }, () => vitestReport('ghost', 1, 1))
    const { errors } = buildSnapshot({ plan: planOf('s1'), testReports: reports }, now)
    expect(errors).toHaveLength(101)
    expect(errors[99]).toEqual(stepNotInPlan(100))
    expect(errors[100]).toEqual({
      file: 'test-report',
      location: null,
      field: null,
      message: 'too many errors, only the first 100 are shown',
    })
  })

  it('lists the decisions errors, then the report errors, then the agent error', () => {
    const snapshot = buildSnapshot(
      { plan: planOf('s1'), decisions: '{', testReports: [{ step: 's9', text: '{' }] },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toEqual(['decisions.jsonl', 'test-report', 'agent-state'])
  })

  it('reads no report when the plan is unusable', () => {
    const snapshot = buildSnapshot({ plan: '{', testReports: [vitestReport('s1', 1, 1), { step: 's1', text: '{' }] }, now)
    expect(snapshot.steps).toEqual([])
    expect(snapshot.errors).toEqual([{ file: 'plan.json', location: null, field: null, message: 'is not valid JSON' }])
  })

  it('carries no failure text of the report into the snapshot', () => {
    const failure = 'AssertionError: expected 1 to be 2 at /home/dev/secret.ts:12'
    const vitest = JSON.stringify({
      numTotalTests: 2,
      numPassedTests: 1,
      numFailedTestSuites: 0,
      testResults: [{ assertionResults: [{ status: 'failed', failureMessages: [failure] }] }],
    })
    const cucumber = JSON.stringify([
      { elements: [{ steps: [{ result: { status: 'failed', error_message: failure } }] }] },
    ])
    const snapshot = buildSnapshot(
      { plan: planOf('s1'), testReports: [{ step: 's1', text: vitest }, { step: 's1', text: cucumber }] },
      now,
    )
    expect(snapshot.steps[0]?.facts).toHaveLength(2)
    expect(JSON.stringify(snapshot)).not.toContain('AssertionError')
    expect(JSON.stringify(snapshot)).not.toContain('secret.ts')
  })
})

describe('buildSnapshot with a contradicted done claim', () => {
  const vitestReport = (stepId: string, total: number, passed: number, failedSuites = passed === total ? 0 : 1) => ({
    step: stepId,
    text: JSON.stringify({ numTotalTests: total, numPassedTests: passed, numFailedTestSuites: failedSuites }),
  })

  const cucumberReport = (stepId: string, total: number, passed: number) => ({
    step: stepId,
    text: JSON.stringify([
      {
        elements: Array.from({ length: total }, (_, index) => ({
          steps: [{ result: { status: index < passed ? 'passed' : 'failed' } }],
        })),
      },
    ]),
  })

  const strykerReport = (stepId: string) => ({
    step: stepId,
    text: JSON.stringify({
      schemaVersion: '1.0',
      files: { 'src/a.ts': { mutants: [{ status: 'Killed' }, { status: 'Survived' }] } },
    }),
  })

  const donePlan = () => planText(step({ status: 'done' }))

  it('done_step_with_failed_vitest_run_gets_contradicted_fact_after_its_verified_fact', () => {
    const snapshot = buildSnapshot({ plan: donePlan(), testReports: [vitestReport('s1', 5, 3)] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '3 of 5 passed' },
      {
        origin: 'contradicted',
        source: 'vitest',
        label: 'Marked done, but the latest run failed: 3 of 5 passed',
      },
    ])
  })

  it('done_step_with_all_passed_but_failed_suite_is_contradicted', () => {
    const snapshot = buildSnapshot({ plan: donePlan(), testReports: [vitestReport('s1', 5, 5, 1)] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '5 of 5 passed, run failed' },
      {
        origin: 'contradicted',
        source: 'vitest',
        label: 'Marked done, but the latest run failed: 5 of 5 passed, run failed',
      },
    ])
  })

  it('done_step_with_failed_cucumber_js_run_is_contradicted', () => {
    const snapshot = buildSnapshot({ plan: donePlan(), testReports: [cucumberReport('s1', 4, 2)] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'cucumber-js', label: '2 of 4 passed' },
      {
        origin: 'contradicted',
        source: 'cucumber-js',
        label: 'Marked done, but the latest run failed: 2 of 4 passed',
      },
    ])
  })

  it('in_progress_step_with_failed_run_has_no_contradicted_fact', () => {
    const plan = planText(step({ status: 'in_progress' }))
    const snapshot = buildSnapshot({ plan, testReports: [vitestReport('s1', 5, 3)] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
  })

  it('done_step_with_passed_run_or_no_run_has_no_contradicted_fact', () => {
    const passed = buildSnapshot(
      { plan: donePlan(), testReports: [vitestReport('s1', 5, 3), vitestReport('s1', 5, 5)] },
      now,
    )
    const noRun = buildSnapshot({ plan: donePlan() }, now)
    expect(passed.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '3 of 5 passed' },
      { origin: 'verified', source: 'vitest', label: '5 of 5 passed' },
    ])
    expect(noRun.steps[0]?.facts).toEqual([])
  })

  it('later_passing_vitest_run_lifts_the_contradiction', () => {
    const snapshot = buildSnapshot(
      { plan: donePlan(), testReports: [vitestReport('s1', 5, 3), vitestReport('s1', 5, 5)] },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '3 of 5 passed' },
      { origin: 'verified', source: 'vitest', label: '5 of 5 passed' },
    ])
  })

  it('later_passing_cucumber_run_leaves_the_failed_vitest_contradiction', () => {
    const snapshot = buildSnapshot(
      { plan: donePlan(), testReports: [vitestReport('s1', 5, 3), cucumberReport('s1', 5, 5)] },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '3 of 5 passed' },
      { origin: 'verified', source: 'cucumber-js', label: '5 of 5 passed' },
      {
        origin: 'contradicted',
        source: 'vitest',
        label: 'Marked done, but the latest run failed: 3 of 5 passed',
      },
    ])
  })

  it('done_step_with_stryker_survivors_only_has_no_contradicted_fact', () => {
    const snapshot = buildSnapshot({ plan: donePlan(), mutationReports: [strykerReport('s1')] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'stryker', label: '50.00% mutation score, 1 surviving' },
    ])
  })

  it('unattached_failed_run_contradicts_no_done_step', () => {
    const entry = JSON.stringify({
      at: '2026-11-23T10:00:00.000Z',
      tool: 'vitest',
      step: null,
      attachment: 'unattached',
      role: null,
      roleFrom: null,
      passed: 3,
      total: 5,
      failedSuites: 1,
    })
    const snapshot = buildSnapshot({ plan: donePlan(), unattachedEntries: [entry] }, now)
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect(snapshot.unattachedFacts).toEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
  })
})

describe('buildSnapshot reading the text of a test report', () => {
  const MAX_TEXT = 1_048_576

  const reading = (text: string): Snapshot =>
    buildSnapshot({ plan: planText(step()), testReports: [{ step: 's1', text }] }, now)

  const factsOf = (text: string) => reading(text).steps[0]?.facts

  const refusal = (message: string) => [{ file: 'test-report', location: 1, field: null, message }]

  const unknownShape = refusal('is not a vitest or cucumber-js JSON report')

  const vitestText = (overlay: Record<string, unknown>): string => {
    const report = { numTotalTests: 5, numPassedTests: 5, ...overlay }
    const failedSuites = report.numPassedTests === report.numTotalTests ? 0 : 1
    return JSON.stringify({ numFailedTestSuites: failedSuites, ...report })
  }

  const padded = (body: string, length: number): string => `${body}${' '.repeat(length - body.length)}`

  const verified = (source: string, label: string) => [{ origin: 'verified', source, label }]

  describe('a vitest report', () => {
    it.each([
      [5, 5],
      [5, 3],
      [5, 0],
      [0, 0],
      [1, 1],
      [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
    ])('is accepted with %i tests of which %i passed, as reported', (total, passed) => {
      const snapshot = reading(vitestText({ numTotalTests: total, numPassedTests: passed }))
      expect(snapshot.steps[0]?.facts).toEqual(verified('vitest', `${passed} of ${total} passed`))
      expect(snapshot.errors).toEqual([])
    })

    it.each([
      [5, 3, 1, '3 of 5 passed'],
      [5, 3, 0, '3 of 5 passed'],
      [5, 4, 1, '4 of 5 passed'],
      [5, 5, 0, '5 of 5 passed'],
      [5, 5, 1, '5 of 5 passed, run failed'],
      [5, 5, 3, '5 of 5 passed, run failed'],
      [0, 0, 1, '0 of 0 passed, run failed'],
    ])('labels %i tests of which %i passed with %i failed suites as "%s"', (total, passed, failedSuites, label) => {
      const text = vitestText({ numTotalTests: total, numPassedTests: passed, numFailedTestSuites: failedSuites })
      expect(factsOf(text)).toEqual(verified('vitest', label))
    })

    it.each([
      ['one more passed than total', { numTotalTests: 5, numPassedTests: 6 }],
      ['a negative total', { numTotalTests: -1, numPassedTests: 0 }],
      ['a negative passed count', { numPassedTests: -1 }],
      ['a fractional total', { numTotalTests: 2.5, numPassedTests: 2 }],
      ['a fractional passed count', { numPassedTests: 2.5 }],
      ['an unsafe integer total', { numTotalTests: 2 ** 53, numPassedTests: 0 }],
      ['a string total', { numTotalTests: '5' }],
      ['a string passed count', { numPassedTests: '5' }],
      ['a missing total', { numTotalTests: undefined }],
      ['a missing passed count', { numPassedTests: undefined }],
      ['a missing failed suites count', { numFailedTestSuites: undefined }],
      ['a negative failed suites count', { numFailedTestSuites: -1 }],
      ['a fractional failed suites count', { numFailedTestSuites: 1.5 }],
      ['a string failed suites count', { numFailedTestSuites: '1' }],
      ['a null failed suites count', { numFailedTestSuites: null }],
    ])('is refused as an unknown shape with %s', (_, overlay) => {
      const snapshot = reading(vitestText(overlay))
      expect(snapshot.steps[0]?.facts).toEqual([])
      expect(snapshot.errors).toEqual(unknownShape)
    })

    it('is refused as an unknown shape when it is an empty object', () => {
      expect(reading('{}').errors).toEqual(unknownShape)
    })
  })

  describe('a text that is not a usable report', () => {
    it.each([
      ['an empty text', ''],
      ['a truncated document', '{"numTotalTests": 5'],
      ['plain prose', 'not json'],
    ])('is refused as invalid JSON for %s', (_, text) => {
      expect(reading(text).errors).toEqual(refusal('is not valid JSON'))
      expect(factsOf(text)).toEqual([])
    })

    it.each([
      ['null', 'null'],
      ['a number', '5'],
      ['a string', '"vitest"'],
      ['a boolean', 'true'],
      ['an array holding null', '[null]'],
      ['an array holding an array', '[[]]'],
      ['deeply nested arrays', `${'['.repeat(500)}${']'.repeat(500)}`],
      ['an array of features without elements', '[{}]'],
    ])('is refused as an unknown shape without throwing for %s', (_, text) => {
      expect(reading(text).errors).toEqual(unknownShape)
      expect(factsOf(text)).toEqual([])
    })

    it('is refused when one character over the bound, before it is parsed', () => {
      const text = padded(vitestText({}), MAX_TEXT + 1)
      expect(text).toHaveLength(MAX_TEXT + 1)
      expect(reading(text).errors).toEqual(refusal(`exceeds ${MAX_TEXT} characters`))
      expect(factsOf(text)).toEqual([])
    })

    it('is accepted at exactly the bound', () => {
      const text = padded(vitestText({}), MAX_TEXT)
      expect(text).toHaveLength(MAX_TEXT)
      expect(factsOf(text)).toEqual(verified('vitest', '5 of 5 passed'))
    })
  })

  describe('a cucumber-js JSON report', () => {
    const scenario = (...statuses: unknown[]): Record<string, unknown> => ({
      type: 'scenario',
      steps: statuses.map((status) => ({ result: { status } })),
    })

    const feature = (...elements: unknown[]): Record<string, unknown> => ({ keyword: 'Feature', elements })

    const cucumberText = (...features: unknown[]): string => JSON.stringify(features)

    const labeled = (label: string) => verified('cucumber-js', label)

    it('counts a scenario as passed when every one of its steps passed', () => {
      expect(factsOf(cucumberText(feature(scenario('passed', 'passed'), scenario('passed'))))).toEqual(
        labeled('2 of 2 passed'),
      )
    })

    it.each(['failed', 'skipped', 'pending', 'undefined', 'ambiguous', 'unknown'])(
      'does not count a scenario with one %s step as passed',
      (status) => {
        const text = cucumberText(feature(scenario('passed', status, 'passed'), scenario('passed')))
        expect(factsOf(text)).toEqual(labeled('1 of 2 passed'))
      },
    )

    it('does not count a scenario whose last step is a failed hidden hook', () => {
      const hook = { hidden: true, keyword: 'After', result: { status: 'failed' } }
      const text = cucumberText(feature({ type: 'scenario', steps: [{ result: { status: 'passed' } }, hook] }))
      expect(factsOf(text)).toEqual(labeled('0 of 1 passed'))
    })

    it('counts a scenario with no step as passed', () => {
      expect(factsOf(cucumberText(feature(scenario())))).toEqual(labeled('1 of 1 passed'))
    })

    it('sums the scenarios of every feature and never adds a failed suites suffix', () => {
      const text = cucumberText(feature(scenario('passed'), scenario('failed')), feature(scenario('passed')), feature())
      expect(factsOf(text)).toEqual(labeled('2 of 3 passed'))
    })

    it.each([
      ['no feature', '[]'],
      ['a feature with no scenario', cucumberText(feature())],
    ])('reports 0 of 0 for %s', (_, text) => {
      expect(factsOf(text)).toEqual(labeled('0 of 0 passed'))
    })

    it.each([
      ['a null feature', cucumberText(null)],
      ['a feature whose elements is not an array', cucumberText({ elements: {} })],
      ['a null scenario', cucumberText(feature(null))],
      ['a scenario whose steps is not an array', cucumberText(feature({ steps: 'passed' }))],
      ['a null step', cucumberText(feature({ steps: [null] }))],
      ['a step with no result', cucumberText(feature({ steps: [{}] }))],
      ['a step whose result is null', cucumberText(feature({ steps: [{ result: null }] }))],
      ['a step with no status', cucumberText(feature({ steps: [{ result: {} }] }))],
      ['a step whose status is not a string', cucumberText(feature(scenario(1)))],
      ['one bad scenario after good ones', cucumberText(feature(scenario('passed'), null))],
      ['one bad feature after good ones', cucumberText(feature(scenario('passed')), null)],
    ])('is refused whole for %s', (_, text) => {
      expect(reading(text).errors).toEqual(unknownShape)
      expect(factsOf(text)).toEqual([])
    })
  })
})

describe('buildSnapshot with mutation reports', () => {
  const MAX_TEXT = 1_048_576

  const mutantsOf = (counts: Record<string, number>): Record<string, unknown>[] =>
    Object.entries(counts).flatMap(([status, count]) =>
      Array.from({ length: count }, () => ({ status })),
    )

  const strykerText = (counts: Record<string, number>, overlay: Record<string, unknown> = {}): string =>
    JSON.stringify({ schemaVersion: '1.0', files: { 'src/a.ts': { language: 'typescript', mutants: mutantsOf(counts) } }, ...overlay })

  const mutationReport = (stepId: string, counts: Record<string, number>) => ({ step: stepId, text: strykerText(counts) })

  const labeled = (label: string) => [{ origin: 'verified', source: 'stryker', label }]

  const mutationFactsOf = (text: string) =>
    buildSnapshot({ plan: planOf('s1'), mutationReports: [{ step: 's1', text }] }, now).steps[0]?.facts

  const refusal = (message: string, location = 1) => [{ file: 'mutation-report', location, field: null, message }]

  it('attaches a verified stryker fact labeled with the score and the surviving count to its step only', () => {
    const snapshot = buildSnapshot(
      { plan: planOf('s1', 's2'), mutationReports: [mutationReport('s2', { Killed: 3, Survived: 1 })] },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect(snapshot.steps[1]?.facts).toEqual(labeled('75.00% mutation score, 1 surviving'))
    expect(snapshot.errors).toEqual([])
  })

  it.each([
    ['floors 9 of 11 to 81.81', { Killed: 9, Survived: 2 }, '81.81% mutation score, 2 surviving'],
    ['floors 2 of 3 to 66.66', { Killed: 2, Survived: 1 }, '66.66% mutation score, 1 surviving'],
    ['never reads 100.00 with a survivor', { Killed: 20001, Survived: 1 }, '99.99% mutation score, 1 surviving'],
    ['reads 0.00 when nothing is detected', { Survived: 3 }, '0.00% mutation score, 3 surviving'],
    ['reads 100.00 when nothing survives', { Killed: 7 }, '100.00% mutation score, 0 surviving'],
    ['pads a single digit of hundredths', { Killed: 1, Survived: 19 }, '5.00% mutation score, 19 surviving'],
    ['pads the hundredths with a zero', { Killed: 1005, Survived: 8995 }, '10.05% mutation score, 8995 surviving'],
    ['counts a timeout as detected', { Timeout: 1, Survived: 1 }, '50.00% mutation score, 1 surviving'],
    ['counts a mutant with no coverage as surviving', { Killed: 1, NoCoverage: 1 }, '50.00% mutation score, 1 surviving'],
    ['counts survived and no coverage together', { Killed: 8, Timeout: 1, Survived: 1, NoCoverage: 1 }, '81.81% mutation score, 2 surviving'],
  ])('%s', (_, counts, label) => {
    expect(mutationFactsOf(strykerText(counts))).toEqual(labeled(label))
  })

  it.each(['Ignored', 'CompileError', 'RuntimeError', 'Pending'])('does not count a %s mutant', (status) => {
    expect(mutationFactsOf(strykerText({ Killed: 1, Survived: 1, [status]: 5 }))).toEqual(
      labeled('50.00% mutation score, 1 surviving'),
    )
  })

  it('sums the mutants of every file of the report', () => {
    const text = JSON.stringify({
      schemaVersion: '1.0',
      files: {
        'src/a.ts': { mutants: mutantsOf({ Killed: 1, Survived: 1 }) },
        'src/b.ts': { mutants: mutantsOf({ Killed: 2 }) },
        'src/c.ts': { mutants: [] },
      },
    })
    expect(mutationFactsOf(text)).toEqual(labeled('75.00% mutation score, 1 surviving'))
  })

  it('reads a file named __proto__ like any other', () => {
    const text = '{"schemaVersion":"1.0","files":{"__proto__":{"mutants":[{"status":"Killed"},{"status":"Survived"}]}}}'
    expect(mutationFactsOf(text)).toEqual(labeled('50.00% mutation score, 1 surviving'))
  })

  it('states the score without ruling on the thresholds of the report', () => {
    const high = mutationFactsOf(strykerText({ Killed: 3, Survived: 1 }, { thresholds: { high: 90, low: 80 } }))
    const none = mutationFactsOf(strykerText({ Killed: 3, Survived: 1 }))
    expect(high).toEqual(none)
  })

  it('lists the declared facts, then the test report facts, then the mutation facts in input order', () => {
    const vitest = JSON.stringify({ numTotalTests: 2, numPassedTests: 2, numFailedTestSuites: 0 })
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: decisionLine('s1', 'a'),
        testReports: [{ step: 's1', text: vitest }],
        mutationReports: [mutationReport('s1', { Killed: 1, Survived: 1 }), mutationReport('s1', { Killed: 1 })],
      },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'declared', source: 'decisions.jsonl', label: 'a' },
      { origin: 'verified', source: 'vitest', label: '2 of 2 passed' },
      { origin: 'verified', source: 'stryker', label: '50.00% mutation score, 1 surviving' },
      { origin: 'verified', source: 'stryker', label: '100.00% mutation score, 0 surviving' },
    ])
  })

  it('builds the same snapshot whether the mutation reports are absent or empty', () => {
    const files = { plan: planOf('s1'), decisions: decisionLine('s1', 'a') }
    expect(buildSnapshot({ ...files, mutationReports: [] }, now)).toEqual(buildSnapshot(files, now))
  })

  const stepNotInPlan = (location: number) => unknownStepError('mutation-report', location)

  it('adds an error at the report position and no fact when its step is not in the plan', () => {
    const reports = [mutationReport('s1', { Killed: 1 }), mutationReport('s9', { Killed: 1 })]
    const snapshot = buildSnapshot({ plan: planOf('s1'), mutationReports: reports }, now)
    expect(snapshot.steps[0]?.facts).toHaveLength(1)
    expect(snapshot.errors).toEqual([stepNotInPlan(2)])
  })

  it('reports an unmatched malformed report as an unmatched step only', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), mutationReports: [{ step: 's9', text: '{' }] }, now)
    expect(snapshot.errors).toEqual([stepNotInPlan(1)])
  })

  it('reports a report whose step is an Object.prototype name instead of throwing', () => {
    const reports = [mutationReport('toString', { Killed: 1 }), mutationReport('__proto__', { Killed: 1 })]
    const snapshot = buildSnapshot({ plan: planOf('s1'), mutationReports: reports }, now)
    expect(snapshot.errors).toEqual([stepNotInPlan(1), stepNotInPlan(2)])
  })

  it('attaches a report to a step whose id is an Object.prototype name', () => {
    const snapshot = buildSnapshot({ plan: planOf('__proto__'), mutationReports: [mutationReport('__proto__', { Killed: 1 })] }, now)
    expect(snapshot.steps[0]?.facts).toEqual(labeled('100.00% mutation score, 0 surviving'))
    expect(snapshot.errors).toEqual([])
  })

  it.each([
    ['text that is not JSON', '{', 'is not valid JSON'],
    ['an empty text', '', 'is not valid JSON'],
    ['an array', '[]', 'is not a Stryker mutation report'],
    ['null', 'null', 'is not a Stryker mutation report'],
    ['a string', '"report"', 'is not a Stryker mutation report'],
    ['a document with no schemaVersion', '{"files":{"a":{"mutants":[{"status":"Killed"}]}}}', 'is not a Stryker mutation report'],
    ['a schemaVersion that is not a string', '{"schemaVersion":2,"files":{"a":{"mutants":[{"status":"Killed"}]}}}', 'is not a Stryker mutation report'],
    ['a document with no files', '{"schemaVersion":"1.0"}', 'is not a Stryker mutation report'],
    ['files that is null', '{"schemaVersion":"1.0","files":null}', 'is not a Stryker mutation report'],
    ['files that is an array', '{"schemaVersion":"1.0","files":[{"mutants":[{"status":"Killed"}]}]}', 'is not a Stryker mutation report'],
    ['a file that is null', '{"schemaVersion":"1.0","files":{"a":null}}', 'is not a Stryker mutation report'],
    ['a file with no mutants', '{"schemaVersion":"1.0","files":{"a":{}}}', 'is not a Stryker mutation report'],
    ['a file whose mutants is not an array', '{"schemaVersion":"1.0","files":{"a":{"mutants":{}}}}', 'is not a Stryker mutation report'],
    ['one bad file after a good one', '{"schemaVersion":"1.0","files":{"a":{"mutants":[{"status":"Killed"}]},"b":{}}}', 'is not a Stryker mutation report'],
    ['a mutant that is null', '{"schemaVersion":"1.0","files":{"a":{"mutants":[null]}}}', 'is not a Stryker mutation report'],
    ['a mutant with no status', '{"schemaVersion":"1.0","files":{"a":{"mutants":[{}]}}}', 'is not a Stryker mutation report'],
    ['a status that is not a string', '{"schemaVersion":"1.0","files":{"a":{"mutants":[{"status":1}]}}}', 'is not a Stryker mutation report'],
    ['a status outside the Stryker set', '{"schemaVersion":"1.0","files":{"a":{"mutants":[{"status":"killed"}]}}}', 'is not a Stryker mutation report'],
    ['one bad mutant after good ones', '{"schemaVersion":"1.0","files":{"a":{"mutants":[{"status":"Killed"},{"status":"Nope"}]}}}', 'is not a Stryker mutation report'],
    ['no file', '{"schemaVersion":"1.0","files":{}}', 'has no mutant to score'],
    ['a file with no mutant', '{"schemaVersion":"1.0","files":{"a":{"mutants":[]}}}', 'has no mutant to score'],
    ['only ignored mutants', strykerText({ Ignored: 2 }), 'has no mutant to score'],
    ['only mutants that cannot be counted', strykerText({ Ignored: 1, CompileError: 1, RuntimeError: 1, Pending: 1 }), 'has no mutant to score'],
    ['an oversized text', `${strykerText({ Killed: 1 })}${' '.repeat(MAX_TEXT)}`, `exceeds ${MAX_TEXT} characters`],
  ])('adds one error and keeps every other fact for %s', (_, text, message) => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1', 's2'),
        decisions: decisionLine('s1', 'a'),
        mutationReports: [mutationReport('s2', { Killed: 1, Survived: 1 }), { step: 's1', text }],
      },
      now,
    )
    expect(snapshot.steps[0]?.facts).toEqual([{ origin: 'declared', source: 'decisions.jsonl', label: 'a' }])
    expect(snapshot.steps[1]?.facts).toEqual(labeled('50.00% mutation score, 1 surviving'))
    expect(snapshot.errors).toEqual(refusal(message, 2))
  })

  it('accepts a text of exactly the size bound and refuses one unit more', () => {
    const body = strykerText({ Killed: 1 })
    const padded = (length: number): string => `${body}${' '.repeat(length - body.length)}`
    expect(mutationFactsOf(padded(MAX_TEXT))).toEqual(labeled('100.00% mutation score, 0 surviving'))
    expect(mutationFactsOf(padded(MAX_TEXT + 1))).toEqual([])
  })

  it('carries nothing of the report source text into the snapshot', () => {
    const marker = 'LEAK-MARKER'
    const text = JSON.stringify({
      schemaVersion: '1.0',
      thresholds: { high: 90, low: 80, note: marker },
      config: { note: marker },
      files: {
        'src/a.ts': {
          source: marker,
          mutants: [
            { status: 'Survived', replacement: marker, statusReason: marker, mutatorName: marker, id: marker },
            { status: 'Killed', replacement: marker, statusReason: marker },
          ],
        },
      },
    })
    const snapshot = buildSnapshot({ plan: planOf('s1'), mutationReports: [{ step: 's1', text }, { step: 's1', text: `${text}x` }] }, now)
    expect(snapshot.steps[0]?.facts).toEqual(labeled('50.00% mutation score, 1 surviving'))
    expect(JSON.stringify(snapshot)).not.toContain(marker)
  })

  it('caps the mutation report errors and says so', () => {
    const reports = Array.from({ length: 101 }, () => mutationReport('ghost', { Killed: 1 }))
    const { errors } = buildSnapshot({ plan: planOf('s1'), mutationReports: reports }, now)
    expect(errors).toHaveLength(101)
    expect(errors[99]).toEqual(stepNotInPlan(100))
    expect(errors[100]).toEqual({
      file: 'mutation-report',
      location: null,
      field: null,
      message: 'too many errors, only the first 100 are shown',
    })
  })

  it('lists the decisions errors, then the test report errors, then the mutation report errors, then the agent error', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: '{',
        testReports: [{ step: 's9', text: '{' }],
        mutationReports: [{ step: 's9', text: '{' }],
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toEqual(['decisions.jsonl', 'test-report', 'mutation-report', 'agent-state'])
  })

  it('reads no mutation report when the plan is unusable', () => {
    const snapshot = buildSnapshot({ plan: '{', mutationReports: [mutationReport('s1', { Killed: 1 }), { step: 's1', text: '{' }] }, now)
    expect(snapshot.steps).toEqual([])
    expect(snapshot.errors).toEqual([{ file: 'plan.json', location: null, field: null, message: 'is not valid JSON' }])
  })
})

describe('buildSnapshot with a CI status', () => {
  const MAX_TEXT = 1_048_576
  const rollupMessage = 'is not a gh check status rollup'

  const checkRun = (overlay: Record<string, unknown> = {}): Record<string, unknown> => ({
    __typename: 'CheckRun',
    name: 'test',
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
    detailsUrl: 'https://example.invalid/run/1',
    workflowName: 'ci',
    startedAt: '2026-11-11T09:00:00Z',
    completedAt: '2026-11-11T09:05:00Z',
    ...overlay,
  })

  const rollupText = (checks: unknown, headRefOid: unknown = 'abc123'): string =>
    JSON.stringify({ headRefOid, statusCheckRollup: checks })

  const ciOf = (text: string) => buildSnapshot({ plan: planOf('s1'), ciStatus: text }, now).ci

  const stateOf = (...checks: Record<string, unknown>[]) => ciOf(rollupText(checks))?.state

  const refusal = (message: string) => [{ file: 'ci-status', location: null, field: null, message }]

  it('gives no CI fact and no error when no CI status is given', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1') }, now)
    expect(snapshot.ci).toBeNull()
    expect(snapshot.errors).toEqual([])
  })

  it('yields a verified gh fact for the head commit when every check passed', () => {
    expect(ciOf(rollupText([checkRun(), checkRun({ name: 'bdd' })]))).toEqual({
      origin: 'verified',
      source: 'gh',
      headCommit: 'abc123',
      state: 'passed',
    })
  })

  it.each(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'])(
    'is failed when a check concluded with %s',
    (conclusion) => {
      expect(stateOf(checkRun(), checkRun({ conclusion }))).toBe('failed')
    },
  )

  it.each(['SUCCESS', 'NEUTRAL', 'SKIPPED'])('is passed when the only check concluded with %s', (conclusion) => {
    expect(stateOf(checkRun({ conclusion }))).toBe('passed')
  })

  it.each(['REQUESTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'PENDING'])(
    'is pending when a check is %s, whatever its conclusion says',
    (status) => {
      expect(stateOf(checkRun(), checkRun({ status, conclusion: '' }))).toBe('pending')
      expect(stateOf(checkRun({ status, conclusion: 'FAILURE' }))).toBe('pending')
    },
  )

  it('is failed rather than pending when a check failed and another is running', () => {
    const running = checkRun({ status: 'IN_PROGRESS', conclusion: '' })
    const failed = checkRun({ conclusion: 'FAILURE' })
    expect(stateOf(running, failed)).toBe('failed')
    expect(stateOf(failed, running)).toBe('failed')
  })

  it('reads a check run that carries no type name', () => {
    expect(stateOf(checkRun({ __typename: undefined }))).toBe('passed')
  })

  it('leaves the steps identical with and without a CI status and names no step on the fact', () => {
    const decisions = decisionLine('s1', 'a')
    const without = buildSnapshot({ plan: planOf('s1', 's2'), decisions }, now)
    const withCi = buildSnapshot({ plan: planOf('s1', 's2'), decisions, ciStatus: rollupText([checkRun()]) }, now)
    expect(withCi.steps).toEqual(without.steps)
    expect(withCi.steps[0]?.facts).toEqual([{ origin: 'declared', source: 'decisions.jsonl', label: 'a' }])
    expect(Object.keys(withCi.ci ?? {}).sort()).toEqual(['headCommit', 'origin', 'source', 'state'])
  })

  it('keys the fact by the head commit it covers', () => {
    const checks = [checkRun()]
    expect(ciOf(rollupText(checks, 'abc123'))?.headCommit).toBe('abc123')
    expect(ciOf(rollupText(checks, 'def456'))?.headCommit).toBe('def456')
  })

  it.each([
    ['text that is not JSON', '{not json', 'is not valid JSON'],
    ['a document that is null', 'null', rollupMessage],
    ['a document that is an array', '[]', rollupMessage],
    ['no head commit', JSON.stringify({ statusCheckRollup: [checkRun()] }), rollupMessage],
    ['a head commit that is not a string', rollupText([checkRun()], 42), rollupMessage],
    ['no rollup', JSON.stringify({ headRefOid: 'abc123' }), rollupMessage],
    ['a rollup that is not an array', rollupText({ status: 'COMPLETED' }), rollupMessage],
    ['an empty rollup', rollupText([]), 'has no check run'],
    ['an entry that is not a record', rollupText([checkRun(), 'COMPLETED']), rollupMessage],
    ['an entry that is null', rollupText([checkRun(), null]), rollupMessage],
    ['an entry that is an array', rollupText([checkRun(), []]), rollupMessage],
    ['a legacy status context', rollupText([checkRun(), { __typename: 'StatusContext', state: 'SUCCESS' }]), rollupMessage],
    ['an otherwise valid check run typed as a status context', rollupText([checkRun({ __typename: 'StatusContext' })]), rollupMessage],
    ['a type name that is not a string', rollupText([checkRun({ __typename: 7 })]), rollupMessage],
    ['a check without a status', rollupText([checkRun({ status: undefined })]), rollupMessage],
    ['a check with an unknown status', rollupText([checkRun({ status: 'DONE' })]), rollupMessage],
    ['a check with a lower-case status', rollupText([checkRun({ status: 'completed' })]), rollupMessage],
    ['a completed check without a conclusion', rollupText([checkRun({ conclusion: undefined })]), rollupMessage],
    ['a completed check with an empty conclusion', rollupText([checkRun({ conclusion: '' })]), rollupMessage],
    ['a completed check with an unknown conclusion', rollupText([checkRun({ conclusion: 'BROKEN' })]), rollupMessage],
    ['an unusable entry after a failed check', rollupText([checkRun({ conclusion: 'FAILURE' }), { status: 'DONE' }]), rollupMessage],
  ])('adds one fixed error and no fact for %s, and keeps the other facts', (_, text, message) => {
    const decisions = decisionLine('s1', 'a')
    const snapshot = buildSnapshot({ plan: planOf('s1'), decisions, ciStatus: text }, now)
    expect(snapshot.ci).toBeNull()
    expect(snapshot.errors).toEqual(refusal(message))
    expect(snapshot.steps[0]?.facts).toEqual([{ origin: 'declared', source: 'decisions.jsonl', label: 'a' }])
  })

  it('treats a runtime null CI status as no CI status and does not throw', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), ciStatus: null as unknown as string }, now)
    expect(snapshot.ci).toBeNull()
    expect(snapshot.errors).toEqual([])
  })

  it('accepts a text of exactly the size bound and refuses one unit more', () => {
    const body = rollupText([checkRun()])
    const padded = (length: number): string => `${body}${' '.repeat(length - body.length)}`
    expect(ciOf(padded(MAX_TEXT))?.state).toBe('passed')
    const refused = buildSnapshot({ plan: planOf('s1'), ciStatus: padded(MAX_TEXT + 1) }, now)
    expect(refused.ci).toBeNull()
    expect(refused.errors).toEqual(refusal(`exceeds ${MAX_TEXT} characters`))
  })

  it('refuses an oversized text before parsing it', () => {
    const { errors } = buildSnapshot({ plan: planOf('s1'), ciStatus: 'x'.repeat(MAX_TEXT + 1) }, now)
    expect(errors).toEqual(refusal(`exceeds ${MAX_TEXT} characters`))
  })

  it('carries nothing of the status source text but the head commit into the snapshot', () => {
    const marker = 'LEAK-MARKER'
    const text = JSON.stringify({
      headRefOid: 'abc123',
      noise: marker,
      statusCheckRollup: [checkRun({ name: marker, detailsUrl: marker, workflowName: marker, note: marker })],
    })
    const snapshot = buildSnapshot({ plan: planOf('s1'), ciStatus: text }, now)
    expect(snapshot.ci?.state).toBe('passed')
    expect(JSON.stringify(snapshot)).not.toContain(marker)
    const refused = buildSnapshot({ plan: planOf('s1'), ciStatus: `${marker}{` }, now)
    expect(JSON.stringify(refused)).not.toContain(marker)
  })

  it('keeps the CI fact when the plan is unusable and puts its error after the plan errors', () => {
    const snapshot = buildSnapshot({ plan: '{', ciStatus: rollupText([checkRun()]) }, now)
    expect(snapshot.steps).toEqual([])
    expect(snapshot.ci).toEqual({ origin: 'verified', source: 'gh', headCommit: 'abc123', state: 'passed' })
    expect(snapshot.errors.map(({ file }) => file)).toEqual(['plan.json'])
    const refused = buildSnapshot({ plan: '{', ciStatus: '{' }, now, { unavailable: 'host-error' })
    expect(refused.ci).toBeNull()
    expect(refused.errors.map(({ file }) => file)).toEqual(['plan.json', 'ci-status', 'agent-state'])
  })

  it('lists the decisions, test report, mutation report, CI status, then agent errors', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: '{',
        testReports: [{ step: 's9', text: '{' }],
        mutationReports: [{ step: 's9', text: '{' }],
        ciStatus: '{',
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toEqual([
      'decisions.jsonl',
      'test-report',
      'mutation-report',
      'ci-status',
      'agent-state',
    ])
  })
})

describe('buildSnapshot with a cap on verified facts per step', () => {
  const numberedReport = (stepId: string, number: number) => ({
    step: stepId,
    text: JSON.stringify({ numTotalTests: number, numPassedTests: number, numFailedTestSuites: 0 }),
  })

  const numberedReports = (stepId: string, count: number) =>
    Array.from({ length: count }, (_, index) => numberedReport(stepId, index + 1))

  const labelsOfNumbers = (from: number, to: number): string[] =>
    Array.from({ length: to - from + 1 }, (_, index) => `${from + index} of ${from + index} passed`)

  const verifiedLabelsOf = (snapshot: Snapshot, index = 0): string[] =>
    snapshot.steps[index]?.facts.filter(({ origin }) => origin === 'verified').map(({ label }) => label) ?? []

  const strykerReport = (stepId: string) => ({
    step: stepId,
    text: JSON.stringify({
      schemaVersion: '1.0',
      files: { 'src/a.ts': { language: 'typescript', mutants: [{ status: 'Killed' }, { status: 'Survived' }] } },
    }),
  })

  it.each([0, 1, MAX_DECISIONS_PER_STEP - 1, MAX_DECISIONS_PER_STEP])(
    'keeps all %i verified facts of a step at or under the cap and omits none',
    (count) => {
      const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: numberedReports('s1', count) }, now)
      expect(verifiedLabelsOf(snapshot)).toEqual(labelsOfNumbers(1, count))
      expect(snapshot.steps[0]?.omittedFacts).toBe(0)
      expect(snapshot.errors).toEqual([])
    },
  )

  it.each([1, 2, MAX_DECISIONS_PER_STEP])(
    'keeps the last verified facts up to the cap in input order and counts the %i left out',
    (extra) => {
      const total = MAX_DECISIONS_PER_STEP + extra
      const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: numberedReports('s1', total) }, now)
      expect(verifiedLabelsOf(snapshot)).toEqual(labelsOfNumbers(extra + 1, total))
      expect(snapshot.steps[0]?.omittedFacts).toBe(extra)
      expect(snapshot.errors).toEqual([])
    },
  )

  it('never counts or drops the declared facts of a step against the cap', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: [decisionLine('s1', 'a'), decisionLine('s1', 'b')].join('\n'),
        testReports: numberedReports('s1', MAX_DECISIONS_PER_STEP + 1),
      },
      now,
    )
    const facts = snapshot.steps[0]?.facts ?? []
    expect(facts).toHaveLength(MAX_DECISIONS_PER_STEP + 2)
    expect(facts.slice(0, 2)).toEqual([
      { origin: 'declared', source: 'decisions.jsonl', label: 'a' },
      { origin: 'declared', source: 'decisions.jsonl', label: 'b' },
    ])
    expect(verifiedLabelsOf(snapshot)).toEqual(labelsOfNumbers(2, MAX_DECISIONS_PER_STEP + 1))
    expect(snapshot.steps[0]?.omittedFacts).toBe(1)
    expect(snapshot.steps[0]?.omittedDecisions).toBe(0)
  })

  it('caps the test and mutation facts of a step together, dropping the earliest test facts first', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        testReports: numberedReports('s1', 45),
        mutationReports: Array.from({ length: 10 }, () => strykerReport('s1')),
      },
      now,
    )
    const labels = verifiedLabelsOf(snapshot)
    expect(labels).toEqual([...labelsOfNumbers(6, 45), ...Array.from({ length: 10 }, () => '50.00% mutation score, 1 surviving')])
    expect(snapshot.steps[0]?.omittedFacts).toBe(5)
  })

  it('applies the cap to each step on its own, whatever interleaving', () => {
    const over = numberedReports('s1', MAX_DECISIONS_PER_STEP + 2)
    const other = numberedReports('s2', 3)
    const testReports = [...over.slice(0, 10), ...other.slice(0, 1), ...over.slice(10), ...other.slice(1)]
    const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), testReports }, now)
    expect(verifiedLabelsOf(snapshot, 0)).toEqual(labelsOfNumbers(3, MAX_DECISIONS_PER_STEP + 2))
    expect(snapshot.steps[0]?.omittedFacts).toBe(2)
    expect(verifiedLabelsOf(snapshot, 1)).toEqual(labelsOfNumbers(1, 3))
    expect(snapshot.steps[1]?.omittedFacts).toBe(0)
  })
})

describe('buildSnapshot with a bound on reports per build', () => {
  const vitestText = JSON.stringify({ numTotalTests: 1, numPassedTests: 1, numFailedTestSuites: 0 })
  const strykerText = JSON.stringify({
    schemaVersion: '1.0',
    files: { 'src/a.ts': { language: 'typescript', mutants: [{ status: 'Killed' }] } },
  })

  const kinds = [
    { kind: 'test', file: 'test-report', key: 'testReports', validText: vitestText },
    { kind: 'mutation', file: 'mutation-report', key: 'mutationReports', validText: strykerText },
  ] as const

  const boundError = (file: string) => ({
    file,
    location: null,
    field: null,
    message: 'too many reports, only the last 200 are read',
  })

  const reportsOf = (count: number, first: { step: string; text: string }, validText: string) => [
    first,
    ...Array.from({ length: count - 1 }, () => ({ step: 's1', text: validText })),
  ]

  const hostileFirstReports = (validText: string) => [
    ['valid for a step of the plan', { step: 's1', text: validText }, 0],
    ['for a step that is not in the plan', { step: 's9', text: validText }, 1],
    ['malformed', { step: 's1', text: '{' }, 1],
  ] as const

  const unreadableFirstReport = {
    step: 's1',
    get text(): string {
      throw new Error('read')
    },
  }

  it('bounds the reports of a build at 200 of each kind', () => {
    expect(MAX_REPORTS_PER_BUILD).toBe(200)
  })

  describe.each(kinds)('for $kind reports', ({ file, key, validText }) => {
    const buildWith = (reports: readonly { step: string; text: string }[], more: Record<string, unknown> = {}) =>
      buildSnapshot({ plan: planOf('s1'), [key]: reports, ...more }, now)

    it.each(hostileFirstReports(validText))(
      'reads all 200 reports, the first being %s, and adds no bound error',
      (_, first, errorCount) => {
        const snapshot = buildWith(reportsOf(MAX_REPORTS_PER_BUILD, first, validText))
        expect(snapshot.errors).not.toContainEqual(boundError(file))
        expect(snapshot.errors).toHaveLength(errorCount)
      },
    )

    it('reads the first of 200 reports', () => {
      expect(() => buildWith(reportsOf(MAX_REPORTS_PER_BUILD, unreadableFirstReport, validText))).toThrow('read')
    })

    it('never reads the first of 201 reports', () => {
      const snapshot = buildWith(reportsOf(MAX_REPORTS_PER_BUILD + 1, unreadableFirstReport, validText))
      expect(snapshot.errors).toEqual([boundError(file)])
    })

    it.each(hostileFirstReports(validText))(
      'does not read the first of 201 reports, being %s, and adds exactly one bound error',
      (_, first) => {
        const snapshot = buildWith(reportsOf(MAX_REPORTS_PER_BUILD + 1, first, validText))
        expect(snapshot.errors).toEqual([boundError(file)])
        expect(snapshot.steps[0]?.facts).toHaveLength(MAX_DECISIONS_PER_STEP)
        expect(snapshot.steps[0]?.omittedFacts).toBe(MAX_REPORTS_PER_BUILD - MAX_DECISIONS_PER_STEP)
      },
    )

    it('keeps the input position of a kept report that is not in the plan', () => {
      const reports = [
        ...Array.from({ length: MAX_REPORTS_PER_BUILD + 4 }, () => ({ step: 's1', text: validText })),
        { step: 's9', text: validText },
      ]
      expect(buildWith(reports).errors).toEqual([boundError(file), unknownStepError(file, MAX_REPORTS_PER_BUILD + 5)])
    })

    it('lists the bound error first and keeps it out of the error cap', () => {
      const reports = Array.from({ length: MAX_REPORTS_PER_BUILD + 1 }, () => ({ step: 's9', text: validText }))
      const { errors } = buildWith(reports)
      expect(errors).toHaveLength(102)
      expect(errors[0]).toEqual(boundError(file))
      expect(errors[1]).toEqual(unknownStepError(file, 2))
      expect(errors[100]).toEqual(unknownStepError(file, 101))
      expect(errors[101]).toEqual({
        file,
        location: null,
        field: null,
        message: 'too many errors, only the first 100 are shown',
      })
    })

    it('reads no report and adds no bound error when the plan is unusable', () => {
      const reports = Array.from({ length: MAX_REPORTS_PER_BUILD + 1 }, () => ({ step: 's1', text: validText }))
      const snapshot = buildSnapshot({ plan: '{', [key]: reports }, now)
      expect(snapshot.errors).toEqual([{ file: 'plan.json', location: null, field: null, message: 'is not valid JSON' }])
    })
  })

  it('adds one bound error per kind over the bound, the test report before the mutation report', () => {
    const over = (validText: string) =>
      Array.from({ length: MAX_REPORTS_PER_BUILD + 1 }, () => ({ step: 's1', text: validText }))
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: '{',
        testReports: over(vitestText),
        mutationReports: over(strykerText),
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toEqual([
      'decisions.jsonl',
      'test-report',
      'mutation-report',
      'agent-state',
    ])
    expect(snapshot.errors.slice(1, 3)).toEqual([boundError('test-report'), boundError('mutation-report')])
  })

  it('bounds one kind without touching the other', () => {
    const over = Array.from({ length: MAX_REPORTS_PER_BUILD + 1 }, () => ({ step: 's1', text: vitestText }))
    const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: over, mutationReports: [{ step: 's9', text: '{' }] }, now)
    expect(snapshot.errors).toEqual([boundError('test-report'), unknownStepError('mutation-report', 1)])
  })

  it('echoes no step and no report text in the bound error', () => {
    const over = Array.from({ length: MAX_REPORTS_PER_BUILD + 1 }, () => ({ step: 'secret-step', text: 'secret-text' }))
    const snapshot = buildSnapshot({ plan: planOf('s1'), testReports: over }, now)
    expect(JSON.stringify(snapshot.errors[0])).toBe(JSON.stringify(boundError('test-report')))
  })
})

describe('buildSnapshot with a tool-run signal per step', () => {
  const MAX_TEXT = 1_048_576
  const vitestText = JSON.stringify({ numTotalTests: 5, numPassedTests: 3, numFailedTestSuites: 1 })
  const strykerText = JSON.stringify({
    schemaVersion: '1.0',
    files: { 'src/a.ts': { language: 'typescript', mutants: [{ status: 'Killed' }, { status: 'Survived' }] } },
  })
  const strykerWithoutMutant = JSON.stringify({
    schemaVersion: '1.0',
    files: { 'src/a.ts': { language: 'typescript', mutants: [{ status: 'Ignored' }] } },
  })

  const kinds = [
    {
      kind: 'test',
      file: 'test-report',
      validText: vitestText,
      filesOf: (testReports: { step: string; text: string }[]) => ({ testReports }),
      refusedTexts: [
        ['not JSON', '{'],
        ['over the bound', `${vitestText}${' '.repeat(MAX_TEXT)}`],
        ['of an unknown shape', '{}'],
      ],
    },
    {
      kind: 'mutation',
      file: 'mutation-report',
      validText: strykerText,
      filesOf: (mutationReports: { step: string; text: string }[]) => ({ mutationReports }),
      refusedTexts: [
        ['not JSON', '{'],
        ['over the bound', `${strykerText}${' '.repeat(MAX_TEXT)}`],
        ['of an unknown shape', '{}'],
        ['without a counted mutant', strykerWithoutMutant],
      ],
    },
  ] as const

  const ranToolOf = (snapshot: Snapshot): boolean[] => snapshot.steps.map((built) => built.ranTool)

  it.each([
    ['absent', {}],
    ['empty', { testReports: [], mutationReports: [] }],
  ])('gives every step false when both report kinds are %s', (_, reports) => {
    expect(ranToolOf(buildSnapshot({ plan: planOf('s1', 's2'), ...reports }, now))).toStrictEqual([false, false])
  })

  it('gives false to a step with only declared facts', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), decisions: decisionLine('s1', 'a') }, now)
    expect(snapshot.steps[0]?.facts).toHaveLength(1)
    expect(snapshot.steps[0]?.ranTool).toBe(false)
  })

  it('gives true to a step with a test report and to another with a mutation report', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1', 's2', 's3'),
        testReports: [{ step: 's1', text: vitestText }],
        mutationReports: [{ step: 's3', text: strykerText }],
      },
      now,
    )
    expect(ranToolOf(snapshot)).toStrictEqual([true, false, true])
  })

  describe.each(kinds)('for $kind reports', ({ file, validText, filesOf, refusedTexts }) => {
    it('gives the step of the report true and the other step false', () => {
      const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), ...filesOf([{ step: 's2', text: validText }]) }, now)
      expect(snapshot.steps[0]?.ranTool).toBe(false)
      expect(snapshot.steps[1]?.ranTool).toBe(true)
    })

    it.each(refusedTexts)('gives true and no fact to the step of a report %s', (_, text) => {
      const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), ...filesOf([{ step: 's1', text }]) }, now)
      expect(ranToolOf(snapshot)).toStrictEqual([true, false])
      expect(snapshot.steps[0]?.facts).toStrictEqual([])
      expect(snapshot.errors).toHaveLength(1)
      expect(snapshot.errors[0]).toMatchObject({ file, location: 1, field: null })
    })

    it('marks no step for a report naming no plan step and keeps its error', () => {
      const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), ...filesOf([{ step: 's9', text: validText }]) }, now)
      expect(ranToolOf(snapshot)).toStrictEqual([false, false])
      expect(snapshot.errors).toStrictEqual([unknownStepError(file, 1)])
    })

    it('gives true to a step with two reports', () => {
      const report = { step: 's1', text: validText }
      expect(ranToolOf(buildSnapshot({ plan: planOf('s1'), ...filesOf([report, report]) }, now))).toStrictEqual([true])
    })

    it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
      'gives a step named %s false without a report and true with one',
      (id) => {
        expect(ranToolOf(buildSnapshot({ plan: planOf('s1', id) }, now))).toStrictEqual([false, false])
        const snapshot = buildSnapshot({ plan: planOf('s1', id), ...filesOf([{ step: id, text: validText }]) }, now)
        expect(ranToolOf(snapshot)).toStrictEqual([false, true])
      },
    )

    it('keeps a step true when its facts go over the cap', () => {
      const reports = Array.from({ length: MAX_DECISIONS_PER_STEP + 1 }, () => ({ step: 's1', text: validText }))
      const snapshot = buildSnapshot({ plan: planOf('s1'), ...filesOf(reports) }, now)
      expect(snapshot.steps[0]?.omittedFacts).toBe(1)
      expect(snapshot.steps[0]?.ranTool).toBe(true)
    })

    it.each([
      [MAX_REPORTS_PER_BUILD + 1, false],
      [MAX_REPORTS_PER_BUILD, true],
    ])('reads the run of a step from the read window only: %i reports, the first naming s2, give it %s', (count, expected) => {
      const reports = [
        { step: 's2', text: validText },
        ...Array.from({ length: count - 1 }, () => ({ step: 's1', text: validText })),
      ]
      const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), ...filesOf(reports) }, now)
      expect(snapshot.steps[0]?.ranTool).toBe(true)
      expect(snapshot.steps[1]?.ranTool).toBe(expected)
    })
  })
})

describe('buildSnapshot with unattached entries', () => {
  const MAX_TEXT = 1_048_576

  const entryOf = (fields: Record<string, unknown>): string =>
    JSON.stringify({
      at: '2026-11-23T10:00:00.000Z',
      step: null,
      attachment: 'unattached',
      role: null,
      roleFrom: null,
      ...fields,
    })

  const vitestEntry = (overlay: Record<string, unknown> = {}): string =>
    entryOf({ tool: 'vitest', passed: 3, total: 5, failedSuites: 1, ...overlay })

  const cucumberEntry = (passed: number, total: number): string =>
    entryOf({ tool: 'cucumber-js', passed, total, failedSuites: 0 })

  const strykerEntry = (detected: number, surviving: number): string =>
    entryOf({ tool: 'stryker', detected, surviving })

  const unattachedOf = (...entries: string[]): Snapshot =>
    buildSnapshot({ plan: planOf('s1'), unattachedEntries: entries }, now)

  const entryError = (location: number, message: string, field: string | null = null) => ({
    file: 'unattached-entry',
    location,
    field,
    message,
  })

  const notAnEntry = 'is not a verified-facts.jsonl entry'

  it.each([
    ['a vitest entry', vitestEntry(), 'vitest', '3 of 5 passed'],
    ['a vitest entry whose run failed', vitestEntry({ passed: 5, total: 5, failedSuites: 2 }), 'vitest', '5 of 5 passed, run failed'],
    ['a cucumber-js entry', cucumberEntry(2, 3), 'cucumber-js', '2 of 3 passed'],
    ['a stryker entry', strykerEntry(47, 1), 'stryker', '97.91% mutation score, 1 surviving'],
    ['a stryker entry with no survivor', strykerEntry(7, 0), 'stryker', '100.00% mutation score, 0 surviving'],
  ])('lists %s as a verified fact with its tool as source', (_, entry, source, label) => {
    const snapshot = unattachedOf(entry)
    expect(snapshot.unattachedFacts).toStrictEqual([{ origin: 'verified', source, label }])
    expect(snapshot.errors).toStrictEqual([])
  })

  it.each([
    [5, 3, 1],
    [5, 5, 0],
    [5, 5, 2],
    [0, 0, 0],
    [7, 7, 1],
  ])('labels a vitest entry like the report of the same counts: %i total, %i passed, %i failed suites', (total, passed, failedSuites) => {
    const report = { step: 's1', text: JSON.stringify({ numTotalTests: total, numPassedTests: passed, numFailedTestSuites: failedSuites }) }
    const fromReport = buildSnapshot({ plan: planOf('s1'), testReports: [report] }, now).steps[0]?.facts
    expect(unattachedOf(vitestEntry({ passed, total, failedSuites })).unattachedFacts).toStrictEqual(fromReport)
  })

  it.each([
    [47, 1],
    [1, 19],
    [7, 0],
    [0, 3],
  ])('labels a stryker entry of %i detected and %i surviving like the report of the same mutants', (detected, surviving) => {
    const mutants = [
      ...Array.from({ length: detected }, () => ({ status: 'Killed' })),
      ...Array.from({ length: surviving }, () => ({ status: 'Survived' })),
    ]
    const text = JSON.stringify({ schemaVersion: '1.0', files: { 'src/a.ts': { language: 'typescript', mutants } } })
    const fromReport = buildSnapshot({ plan: planOf('s1'), mutationReports: [{ step: 's1', text }] }, now).steps[0]?.facts
    expect(unattachedOf(strykerEntry(detected, surviving)).unattachedFacts).toStrictEqual(fromReport)
  })

  it('keeps the input order across tools and lists two identical entries twice', () => {
    const snapshot = unattachedOf(strykerEntry(1, 1), vitestEntry(), cucumberEntry(1, 1), vitestEntry())
    expect(snapshot.unattachedFacts.map(({ source, label }) => `${source}: ${label}`)).toStrictEqual([
      'stryker: 50.00% mutation score, 1 surviving',
      'vitest: 3 of 5 passed',
      'cucumber-js: 1 of 1 passed',
      'vitest: 3 of 5 passed',
    ])
  })

  it('leaves the steps identical with and without entries', () => {
    const files = { plan: planOf('s1', 's2'), decisions: decisionLine('s1', 'a') }
    const without = buildSnapshot(files, now)
    const withEntries = buildSnapshot({ ...files, unattachedEntries: [vitestEntry(), strykerEntry(1, 1)] }, now)
    expect(withEntries.steps).toStrictEqual(without.steps)
    expect(withEntries.steps.map((built) => built.ranTool)).toStrictEqual([false, false])
  })

  it.each([
    ['text that is not JSON', '{', 'is not valid JSON'],
    ['two lines in one item', `${vitestEntry()}\n${vitestEntry()}`, 'is not valid JSON'],
    ['an empty item', '', 'is not valid JSON'],
    ['null', 'null', notAnEntry],
    ['an array', '[]', notAnEntry],
    ['a line with an extra key', vitestEntry({ stdout: 'x' }), notAnEntry],
    ['a stryker line with nothing detected nor surviving', strykerEntry(0, 0), notAnEntry],
    ['a vitest line with more passed than total', vitestEntry({ passed: 6 }), notAnEntry],
    ['a null step with the attachment role', vitestEntry({ attachment: 'role', role: 'qa', roleFrom: 'host' }), notAnEntry],
    ['a null step with the attachment only-step', vitestEntry({ attachment: 'only-step' }), notAnEntry],
  ])('refuses %s with one error at its position and no fact', (_, entry, message) => {
    const snapshot = unattachedOf(vitestEntry(), entry)
    expect(snapshot.errors).toStrictEqual([entryError(2, message)])
    expect(snapshot.unattachedFacts).toStrictEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
  })

  it.each([
    ['a valid line after a leading newline', `\n${vitestEntry()}`, notAnEntry],
    ['a valid line followed by an empty line', `${vitestEntry()}\n\n`, notAnEntry],
    ['a valid entry spread over several lines', JSON.stringify(JSON.parse(vitestEntry()), null, 2), notAnEntry],
    ['a lone newline', '\n', 'is not valid JSON'],
  ])('refuses %s as one line would be read', (_, entry, message) => {
    const snapshot = unattachedOf(vitestEntry(), entry)
    expect(snapshot.errors).toStrictEqual([entryError(2, message)])
    expect(snapshot.unattachedFacts).toStrictEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
  })

  it.each([
    ['a trailing newline', '\n'],
    ['a trailing carriage return and newline', '\r\n'],
  ])('accepts a valid line with %s', (_, ending) => {
    const snapshot = unattachedOf(`${strykerEntry(7, 0)}${ending}`)
    expect(snapshot.errors).toStrictEqual([])
    expect(snapshot.unattachedFacts).toStrictEqual([{ origin: 'verified', source: 'stryker', label: '100.00% mutation score, 0 surviving' }])
  })

  it.each([
    ['a valid line', vitestEntry()],
    ['a line with an extra key', vitestEntry({ stdout: 'x' })],
    ['an attached line', vitestEntry({ step: 's1', attachment: 'only-step' })],
  ])('parses %s once', (_, entry) => {
    const parse = vi.spyOn(JSON, 'parse')
    try {
      unattachedOf(entry)
      expect(parse.mock.calls.filter(([text]) => text === entry)).toHaveLength(1)
    } finally {
      parse.mockRestore()
    }
  })

  it('refuses a valid attached line as not unattached and puts it on no step', () => {
    const snapshot = unattachedOf(vitestEntry({ step: 's1', attachment: 'only-step' }))
    expect(snapshot.errors).toStrictEqual([entryError(1, 'must be null', 'step')])
    expect(snapshot.unattachedFacts).toStrictEqual([])
    expect(snapshot.steps[0]?.facts).toStrictEqual([])
    expect(snapshot.steps[0]?.ranTool).toBe(false)
  })

  it('accepts a valid line padded to the text bound and refuses one character more before parsing', () => {
    const body = vitestEntry()
    const atBound = unattachedOf(`${body}${' '.repeat(MAX_TEXT - body.length)}`)
    expect(atBound.errors).toStrictEqual([])
    expect(atBound.unattachedFacts).toHaveLength(1)
    const overBound = unattachedOf(`${body}${' '.repeat(MAX_TEXT - body.length + 1)}`)
    expect(overBound.errors).toStrictEqual([entryError(1, `exceeds ${MAX_TEXT} characters`)])
    expect(overBound.unattachedFacts).toStrictEqual([])
    expect(unattachedOf('x'.repeat(MAX_TEXT + 1)).errors).toStrictEqual([entryError(1, `exceeds ${MAX_TEXT} characters`)])
  })

  it('echoes no entry text in an error', () => {
    const secret = 'sentinel-secret'
    const snapshot = unattachedOf(
      vitestEntry({ stdout: secret }),
      `{"tool":"${secret}`,
      vitestEntry({ step: secret, attachment: 'only-step' }),
    )
    expect(snapshot.errors).toHaveLength(3)
    expect(JSON.stringify(snapshot)).not.toContain(secret)
  })

  it('carries neither the role nor the time of a valid unattached entry', () => {
    const snapshot = unattachedOf(vitestEntry({ role: 'security', roleFrom: 'agent', at: '2031-01-02T03:04:05.678Z' }))
    expect(snapshot.errors).toStrictEqual([])
    expect(snapshot.unattachedFacts).toStrictEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
    const text = JSON.stringify(snapshot)
    expect(text).not.toContain('security')
    expect(text).not.toContain('2031')
  })

  it('reads the entries and keeps their facts on an unusable plan, after the plan errors', () => {
    const snapshot = buildSnapshot(
      { plan: '{', unattachedEntries: [vitestEntry(), '{'], ciStatus: '{' },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.unattachedFacts).toStrictEqual([{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }])
    expect(snapshot.errors.map(({ file }) => file)).toStrictEqual(['plan.json', 'unattached-entry', 'ci-status', 'agent-state'])
  })

  it('orders the entry errors after the report errors and before the CI and agent errors', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: '{',
        testReports: [{ step: 's9', text: '{' }],
        mutationReports: [{ step: 's9', text: '{' }],
        unattachedEntries: ['{'],
        ciStatus: '{',
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toStrictEqual([
      'decisions.jsonl',
      'test-report',
      'mutation-report',
      'unattached-entry',
      'ci-status',
      'agent-state',
    ])
  })
})

describe('buildSnapshot with a bound on unattached entries', () => {
  const numberedEntry = (run: number): string =>
    JSON.stringify({
      at: '2026-11-23T10:00:00.000Z',
      tool: 'vitest',
      step: null,
      attachment: 'unattached',
      role: null,
      roleFrom: null,
      passed: run,
      total: run,
      failedSuites: 0,
    })

  const runs = (first: number, last: number): number[] =>
    Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index)

  const numbered = (first: number, last: number): string[] => runs(first, last).map(numberedEntry)

  const labelsOf = (snapshot: Snapshot): string[] => snapshot.unattachedFacts.map(({ label }) => label)

  const labelsOfRuns = (first: number, last: number): string[] => runs(first, last).map((run) => `${run} of ${run} passed`)

  const buildWith = (unattachedEntries?: readonly string[]): Snapshot =>
    buildSnapshot({ plan: planOf('s1'), unattachedEntries }, now)

  it('bounds the unattached facts at 50', () => {
    expect(MAX_UNATTACHED_FACTS).toBe(50)
  })

  it('gives an empty list and a zero count whether the entries are absent or empty', () => {
    const absent = buildWith()
    expect(absent.unattachedFacts).toStrictEqual([])
    expect(absent.omittedUnattachedFacts).toBe(0)
    expect(buildWith([])).toStrictEqual(absent)
  })

  it.each([
    [0, 1, 0],
    [1, 1, 0],
    [49, 1, 0],
    [50, 1, 0],
    [51, 2, 1],
    [60, 11, 10],
  ])('keeps the latest of %i entries, from run %i, and counts %i omitted', (count, first, omitted) => {
    const snapshot = buildWith(numbered(1, count))
    expect(labelsOf(snapshot)).toStrictEqual(labelsOfRuns(first, count))
    expect(snapshot.omittedUnattachedFacts).toBe(omitted)
    expect(snapshot.errors).toStrictEqual([])
  })

  it('reads none of the entries before the last 50, a malformed one included', () => {
    const snapshot = buildWith(['{', ...numbered(1, 50)])
    expect(snapshot.omittedUnattachedFacts).toBe(1)
    expect(snapshot.errors).toStrictEqual([])
    expect(labelsOf(snapshot)).toStrictEqual(labelsOfRuns(1, 50))
  })

  it('reads the first of exactly 50 entries and locates its error at 1', () => {
    const snapshot = buildWith(['{', ...numbered(2, 50)])
    expect(snapshot.errors).toStrictEqual([
      { file: 'unattached-entry', location: 1, field: null, message: 'is not valid JSON' },
    ])
    expect(labelsOf(snapshot)).toStrictEqual(labelsOfRuns(2, 50))
    expect(snapshot.omittedUnattachedFacts).toBe(0)
  })

  it('locates an error by its position in the whole list when earlier entries are omitted', () => {
    const snapshot = buildWith([...numbered(1, 2), '{', ...numbered(4, 52)])
    expect(snapshot.omittedUnattachedFacts).toBe(2)
    expect(snapshot.errors).toStrictEqual([
      { file: 'unattached-entry', location: 3, field: null, message: 'is not valid JSON' },
    ])
    expect(labelsOf(snapshot)).toStrictEqual(labelsOfRuns(4, 52))
  })

  it('gives 50 errors and no too-many-errors marker for 50 malformed entries', () => {
    const snapshot = buildWith(Array.from({ length: 50 }, () => '{'))
    expect(snapshot.errors).toStrictEqual(
      runs(1, 50).map((location) => ({ file: 'unattached-entry', location, field: null, message: 'is not valid JSON' })),
    )
    expect(snapshot.unattachedFacts).toStrictEqual([])
  })

  it('keeps the latest and counts the omitted entries on an unusable plan too', () => {
    const snapshot = buildSnapshot({ plan: '{', unattachedEntries: numbered(1, 55) }, now)
    expect(snapshot.omittedUnattachedFacts).toBe(5)
    expect(labelsOf(snapshot)).toStrictEqual(labelsOfRuns(6, 55))
  })
})

describe('buildSnapshot with a queue', () => {
  const requestLine = (id: string, at = '2026-10-22T10:00:00Z'): string =>
    JSON.stringify({ id, at, step: 's1', role: 'dev-a', type: 'question', text: 'Which table?', blocking: true })

  const queued = (id: string, stepTitle?: string) => ({
    id,
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table?',
    options: [],
    blocking: true,
    waitingTime: { milliseconds: 38 * 60_000, label: '38 min' },
    longWait: true,
    origin: 'request',
    ...(stepTitle === undefined ? {} : { stepTitle }),
  })

  it('queue_item_carries_title_of_its_plan_step', () => {
    const plan = planText(
      step({ id: 's4', title: 'Implementation' }),
      step({ id: 's5', title: 'Refactor the logger', origin: 'proposed' }),
    )
    const request = JSON.stringify({
      id: 'r-1',
      at: '2026-10-22T10:00:00Z',
      step: 's4',
      role: 'dev-b',
      type: 'question',
      text: 'Which table?',
      blocking: true,
    })
    const snapshot = buildSnapshot({ plan, requests: request }, now)
    expect(snapshot.queue.map(({ step: stepId, stepTitle }) => [stepId, stepTitle])).toStrictEqual([
      ['s4', 'Implementation'],
      ['s5', 'Refactor the logger'],
    ])
  })

  it('issue_level_item_carries_no_step_title', () => {
    const featureDiff = [
      'diff --git a/f.feature b/f.feature',
      '--- a/f.feature',
      '+++ b/f.feature',
      '@@ -1,3 +1,3 @@',
      ' @scenario:S4',
      ' Scenario: s',
      '-  Then old',
      '+  Then new',
      '',
    ].join('\n')
    const snapshot = buildSnapshot({ plan: planOf('s1'), featureDiff }, now)
    const [item] = snapshot.queue
    expect(item?.step).toBeNull()
    expect(item).not.toHaveProperty('stepTitle')
  })

  it('request_on_step_missing_from_plan_carries_no_step_title', () => {
    const request = JSON.stringify({
      id: 'r-1',
      at: '2026-10-22T10:00:00Z',
      step: 'x9',
      role: 'dev-a',
      type: 'question',
      text: 'Which table?',
      blocking: true,
    })
    const snapshot = buildSnapshot({ plan: planOf('s1'), requests: request }, now)
    const [item] = snapshot.queue
    expect(item?.step).toBe('x9')
    expect(item).not.toHaveProperty('stepTitle')
  })

  it('rejected_plan_keeps_queue_without_step_titles', () => {
    const snapshot = buildSnapshot({ plan: '{', requests: requestLine('r-1') }, now)
    const [item] = snapshot.queue
    expect(item?.step).toBe('s1')
    expect(item).not.toHaveProperty('stepTitle')
  })

  it('carries the pending requests of the requests file with their waiting time and no error', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1'), requests: requestLine('r-1') }, now)
    expect(snapshot.queue).toStrictEqual([queued('r-1', 'Design')])
    expect(snapshot.omittedRequests).toBe(0)
    expect(snapshot.errors).toStrictEqual([])
  })

  it('leaves out a request the responses file answers', () => {
    const responses = JSON.stringify({ id: 'r-1', at: '2026-10-22T10:10:00Z', answer: 'The orders table.' })
    const requests = `${requestLine('r-1')}\n${requestLine('r-2')}`
    const snapshot = buildSnapshot({ plan: planOf('s1'), requests, responses }, now)
    expect(snapshot.queue).toStrictEqual([queued('r-2', 'Design')])
    expect(snapshot.errors).toStrictEqual([])
  })

  it('carries the oldest 50 pending requests and counts the others as omitted', () => {
    const requests = Array.from({ length: 51 }, (_, index) => requestLine(`r-${index + 1}`)).join('\n')
    const snapshot = buildSnapshot({ plan: planOf('s1'), requests }, now)
    expect(snapshot.queue.map(({ id }) => id)).toStrictEqual(Array.from({ length: 50 }, (_, index) => `r-${index + 1}`))
    expect(snapshot.omittedRequests).toBe(1)
  })

  it.each([
    ['unreadable', true],
    ['too-large', true],
    ['missing', false],
  ] as const)('flags the queue unreadable only when the requests file is %s: %s', (unavailable, flagged) => {
    expect(buildSnapshot({ plan: planOf('s1'), requests: { unavailable } }, now).requestsUnreadable).toBe(flagged)
  })

  it.each([
    ['absent', undefined],
    ['present with a bad line', `${requestLine('r-1')}\n{`],
  ])('does not flag the queue unreadable when the requests file is %s', (_, requests) => {
    expect(buildSnapshot({ plan: planOf('s1'), requests }, now).requestsUnreadable).toBe(false)
  })

  it('flags an unreadable queue on a plan rejected too', () => {
    expect(buildSnapshot({ plan: '{', requests: { unavailable: 'unreadable' } }, now).requestsUnreadable).toBe(true)
  })

  it('unreadable_requests_file_drops_the_waiting_part', () => {
    const plan = planText(step({ status: 'in_progress', startedAt: '2026-10-22T10:00:00Z' }))
    const snapshot = buildSnapshot({ plan, requests: { unavailable: 'unreadable' } }, now)
    expect(snapshot.verdict).toBe('Step 1 of 1, Design for 38 min.')
  })

  const badRequestError = { file: 'requests.jsonl', location: 2, field: null, message: 'is not valid JSON' }

  it.each([
    ['a schema violation', planText(step({ id: 's4', status: 'paused' }))],
    ['text that is not JSON', '{'],
    ['an oversized document', 'x'.repeat(1_048_577)],
    ['an unreadable file', { unavailable: 'unreadable' } as const],
    ['a too-large file', { unavailable: 'too-large' } as const],
  ])('keeps the queue on a plan rejected for %s, its errors after the plan error', (_, plan) => {
    const snapshot = buildSnapshot({ plan, requests: `${requestLine('r-1')}\n{` }, now)
    expect(snapshot.queue).toStrictEqual([queued('r-1')])
    expect(snapshot.errors.map(({ file }) => file)).toStrictEqual(['plan.json', 'requests.jsonl'])
    expect(snapshot.errors[1]).toStrictEqual(badRequestError)
  })

  it('keeps the queue and the requests error, with no plan error, when the plan file is missing', () => {
    const snapshot = buildSnapshot({ plan: { unavailable: 'missing' }, requests: `${requestLine('r-1')}\n{` }, now)
    expect(snapshot.queue).toStrictEqual([queued('r-1')])
    expect(snapshot.errors).toStrictEqual([badRequestError])
  })

  it('orders the queue errors after the unattached-entry errors and before the CI and agent errors', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        decisions: '{',
        testReports: [{ step: 's9', text: '{' }],
        mutationReports: [{ step: 's9', text: '{' }],
        unattachedEntries: ['{'],
        requests: `${requestLine('r-1')}\n{`,
        responses: { unavailable: 'unreadable' },
        ciStatus: '{',
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toStrictEqual([
      'decisions.jsonl',
      'test-report',
      'mutation-report',
      'unattached-entry',
      'requests.jsonl',
      'responses.jsonl',
      'ci-status',
      'agent-state',
    ])
  })

  it('orders the queue errors the same way on a rejected plan', () => {
    const snapshot = buildSnapshot(
      {
        plan: '{',
        unattachedEntries: ['{'],
        requests: `${requestLine('r-1')}\n{`,
        responses: { unavailable: 'unreadable' },
        ciStatus: '{',
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map(({ file }) => file)).toStrictEqual([
      'plan.json',
      'unattached-entry',
      'requests.jsonl',
      'responses.jsonl',
      'ci-status',
      'agent-state',
    ])
  })
})

describe('buildSnapshot with drift items', () => {
  const requestLine = (id: string, stepId = 's1'): string =>
    JSON.stringify({ id, at: '2026-10-22T10:00:00Z', step: stepId, role: 'dev-a', type: 'question', text: 'Which table?', blocking: true })

  const requestsOf = (count: number): string =>
    Array.from({ length: count }, (_, index) => requestLine(`r-${index + 1}`)).join('\n')

  const requestsOn = (stepId: string, count: number): string =>
    Array.from({ length: count }, (_, index) => requestLine(`r-${index + 1}`, stepId)).join('\n')

  const proposed = (id: string, title = 'Refactor the logger') => step({ id, title, origin: 'proposed' })

  it('build_snapshot_counts_pending_per_step_beyond_the_cap', () => {
    const snapshot = buildSnapshot({ plan: planText(step({ id: 's4' })), requests: requestsOn('s4', 51) }, now)
    expect(snapshot.queue).toHaveLength(50)
    expect(snapshot.omittedRequests).toBe(1)
    expect(snapshot.steps[0]?.pendingCount).toBe(51)
  })

  it('build_snapshot_issue_level_request_counts_on_no_step', () => {
    const featureDiff = [
      'diff --git a/f.feature b/f.feature',
      '--- a/f.feature',
      '+++ b/f.feature',
      '@@ -1,3 +1,3 @@',
      ' @scenario:S4',
      ' Scenario: s',
      '-  Then old',
      '+  Then new',
      '',
    ].join('\n')
    const snapshot = buildSnapshot({ plan: planOf('s1'), featureDiff }, now)
    expect(snapshot.queue.map(({ type, step }) => [type, step])).toStrictEqual([['out_of_spec', null]])
    expect(snapshot.pendingTotal).toBe(1)
    expect(snapshot.steps[0]).not.toHaveProperty('pendingCount')
  })

  it('build_snapshot_step_pending_count_absent_at_zero_and_includes_drift', () => {
    const none = buildSnapshot({ plan: planOf('s1') }, now)
    expect(none.steps[0]).not.toHaveProperty('pendingCount')
    const withDrift = buildSnapshot({ plan: planText(step(), proposed('s2')) }, now)
    expect(withDrift.steps.find(({ id }) => id === 's2')?.pendingCount).toBe(1)
    expect(withDrift.steps.find(({ id }) => id === 's1')).not.toHaveProperty('pendingCount')
  })

  it('build_snapshot_pending_total_counts_listed_omitted_and_drift', () => {
    const one = buildSnapshot({ plan: planText(step(), proposed('p0')), requests: requestLine('r-1') }, now)
    expect(one.queue).toHaveLength(2)
    expect(one.pendingTotal).toBe(2)
    const capped = buildSnapshot({ plan: planText(proposed('p0'), proposed('p1')), requests: requestsOf(51) }, now)
    expect(capped.queue).toHaveLength(50)
    expect(capped.omittedRequests).toBe(3)
    expect(capped.pendingTotal).toBe(53)
  })

  it('build_snapshot_pending_total_is_zero_without_requests', () => {
    expect(buildSnapshot({ plan: planOf('s1') }, now).pendingTotal).toBe(0)
  })

  it('build_snapshot_rejected_plan_keeps_pending_total', () => {
    const snapshot = buildSnapshot({ plan: '{', requests: requestsOf(51) }, now)
    expect(snapshot.queue).toHaveLength(50)
    expect(snapshot.omittedRequests).toBe(1)
    expect(snapshot.pendingTotal).toBe(51)
  })

  it('lists a proposed step after the pending requests, as a detected added_step item', () => {
    const requests = requestLine('r-1')
    const snapshot = buildSnapshot({ plan: planText(step({ status: 'in_progress' }), proposed('s3')), requests }, now)
    expect(snapshot.queue.map(({ id }) => id)).toStrictEqual(['r-1', `drift:added_step:${digestOf('s3')}`])
    expect(snapshot.queue[1]).toStrictEqual({
      id: `drift:added_step:${digestOf('s3')}`,
      step: 's3',
      role: 'architect',
      type: 'added_step',
      text: 'Refactor the logger',
      options: ['Approve', 'Reject'],
      blocking: false,
      waitingTime: null,
      origin: 'detected',
      stepTitle: 'Refactor the logger',
    })
    expect(snapshot.omittedRequests).toBe(0)
    expect(snapshot.errors).toStrictEqual([])
  })

  it.each([
    [50, 1, 50, 1],
    [49, 2, 49, 1],
    [0, 51, 0, 1],
  ])('keeps the queue at 50 with %i requests and %i proposed steps, %i of them requests, %i omitted', (requests, steps, kept, omitted) => {
    const plan = planText(...Array.from({ length: steps }, (_, index) => proposed(`p${index}`)))
    const snapshot = buildSnapshot({ plan, requests: requestsOf(requests) }, now)
    expect(snapshot.queue).toHaveLength(50)
    expect(snapshot.queue.filter(({ origin }) => origin === 'request')).toHaveLength(kept)
    expect(snapshot.omittedRequests).toBe(omitted)
  })

  it('adds the omitted drift items to the omitted requests', () => {
    const plan = planText(proposed('p0'), proposed('p1'))
    const snapshot = buildSnapshot({ plan, requests: requestsOf(51) }, now)
    expect(snapshot.queue.map(({ origin }) => origin)).toStrictEqual(Array(50).fill('request'))
    expect(snapshot.omittedRequests).toBe(3)
  })

  // drift-approval S1-S3: the daemon's answer record clears an item, a line of responses.jsonl does not.
  it('lists no item the answer record holds and counts it nowhere, and keeps one only responses.jsonl answers', () => {
    const answer = (id: string): string => JSON.stringify({ id, at: '2026-10-22T11:00:00Z', answer: 'Approve' })
    const plan = planText(proposed('p0'), proposed('p1'), proposed('p2'))
    const snapshot = buildSnapshot(
      {
        plan,
        requests: requestsOf(49),
        responses: answer(`drift:added_step:${digestOf('p1')}`),
        answerRecord: answer(`drift:added_step:${digestOf('p0')}`),
      },
      now,
    )
    expect(snapshot.queue.filter(({ origin }) => origin === 'detected').map(({ step }) => step)).toStrictEqual(['p1'])
    expect(snapshot.omittedRequests).toBe(1)
    expect(snapshot.errors).toStrictEqual([])
  })

  it('refuses a request that takes the id of a drift item: every queue id is unique, the request is listed nowhere', () => {
    const id = `drift:added_step:${digestOf('s3')}`
    const requests = JSON.stringify({ id, at: '2026-10-22T10:00:00Z', step: 's1', role: 'dev-a', type: 'added_step', text: 'Approve me', blocking: true })
    const snapshot = buildSnapshot({ plan: planText(step({ status: 'in_progress' }), proposed('s3')), requests }, now)
    const ids = snapshot.queue.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(snapshot.queue.map((item) => [item.id, item.origin, item.text])).toStrictEqual([[id, 'detected', 'Refactor the logger']])
    expect(snapshot.omittedRequests).toBe(0)
    expect(snapshot.errors).toStrictEqual([
      { file: 'requests.jsonl', location: 1, field: 'id', message: 'uses the reserved prefix drift:' },
    ])
    expect(JSON.stringify(snapshot.errors)).not.toContain(digestOf('s3'))
  })

  it('gives the error of a proposed step id past the cap first, before the decision errors', () => {
    const plan = planText(step(), proposed('a'.repeat(1025)))
    const snapshot = buildSnapshot({ plan, decisions: '{' }, now)
    expect(snapshot.queue).toStrictEqual([])
    expect(snapshot.errors.map(({ file, location }) => [file, location])).toStrictEqual([
      ['plan.json', 'steps[1]'],
      ['decisions.jsonl', 1],
    ])
  })
})

// out-of-scope S1, S2, S15, S16: the scope of the host's run record against the paths git lists.
describe('buildSnapshot with the changes git lists', () => {
  const scopeRuns = (...paths: string[]): string =>
    `${JSON.stringify({
      at: '2026-12-10T10:00:00.000Z',
      invoker: 'pm',
      base: 'a'.repeat(40),
      target: 'origin/main',
      scope: JSON.stringify({ issue: '#225', paths }),
    })}\n`
  const plan = planText(step({ id: 's3', origin: 'proposed' }))
  const outOfScopeTexts = (snapshot: Snapshot): string[] =>
    snapshot.queue.filter(({ type }) => type === 'out_of_scope').map(({ text }) => text)

  it('lists each changed path outside the recorded scope after the added_step items, issue-level', () => {
    const snapshot = buildSnapshot(
      { plan, scopeRuns: scopeRuns('core/src/drift/**'), gitChanges: 'core/src/drift/loop.ts\0daemon/src/main.ts\0' },
      now,
    )
    expect(snapshot.queue.map(({ type, step, text }) => [type, step, text])).toStrictEqual([
      ['added_step', 's3', 'Design'],
      ['out_of_scope', null, 'daemon/src/main.ts'],
    ])
    expect(snapshot.queue[1]?.id).toBe(`drift:out_of_scope:${digestOf('daemon/src/main.ts')}`)
    expect(snapshot.errors).toStrictEqual([])
  })

  it('lists one lost_base item and no out_of_scope item when the daemon says the recorded base is lost (S12)', () => {
    const gitChanges = Array.from({ length: 30 }, (_, index) => `daemon/${index}.ts\0`).join('')
    const snapshot = buildSnapshot({ plan, scopeRuns: scopeRuns('core/src/drift/**'), gitChanges, baseLost: true }, now)
    expect(snapshot.queue.map(({ type, step, options }) => [type, step, options])).toStrictEqual([
      ['added_step', 's3', ['Approve', 'Reject']],
      ['lost_base', null, ['Acknowledge']],
    ])
    expect(snapshot.queue[1]?.id).toBe(`drift:lost_base:${digestOf(`base ${'a'.repeat(40)}`)}`)
    expect(snapshot.errors).toStrictEqual([])
  })

  it('lists no lost_base item while the recorded base is still an ancestor, or without a record', () => {
    const files = { plan, gitChanges: 'daemon/src/main.ts\0' }
    const lost = (snapshot: Snapshot) => snapshot.queue.filter(({ type }) => type === 'lost_base')
    expect(lost(buildSnapshot({ ...files, scopeRuns: scopeRuns('core/**'), baseLost: false }, now))).toStrictEqual([])
    expect(lost(buildSnapshot({ ...files, baseLost: true }, now))).toStrictEqual([])
  })

  it.each([{ unavailable: 'unreadable' }, { unavailable: 'too-large' }] as const)(
    'lists one scope_tamper item with a stable id at every poll when scope.json is %o',
    (scopeFile) => {
      const files = { plan, scopeRuns: scopeRuns('core/**'), scopeFile }
      const tampers = (snapshot: Snapshot) => snapshot.queue.filter(({ type }) => type === 'scope_tamper')
      const [first, ...others] = tampers(buildSnapshot(files, now))
      expect(others).toStrictEqual([])
      expect(first?.options).toStrictEqual(['Acknowledge'])
      expect(tampers(buildSnapshot(files, now)).map(({ id }) => id)).toStrictEqual([first?.id])
    },
  )

  // S13: the daemon record is the only thing that clears an item, and only the answered path's item leaves the queue.
  it('lists no out_of_scope item for a path the answer record approves, and still lists its sibling', () => {
    const answer = JSON.stringify({
      id: `drift:out_of_scope:${digestOf('daemon/src/main.ts')}`,
      at: '2026-12-10T11:00:00Z',
      answer: 'Approve',
    })
    const snapshot = buildSnapshot(
      {
        plan,
        scopeRuns: scopeRuns('core/src/drift/**'),
        gitChanges: 'daemon/src/main.ts\0daemon/src/other.ts\0',
        answerRecord: answer,
      },
      now,
    )
    expect(outOfScopeTexts(snapshot)).toStrictEqual(['daemon/src/other.ts'])
    expect(snapshot.errors).toStrictEqual([])
  })

  // S9, S17: a widening counts only once the host's answer record approves it, never on a responses.jsonl line.
  it.each([
    ['the agent-writable responses.jsonl', 'responses'],
    ['the answer record', 'answerRecord'],
  ] as const)('widens the scope by an Approve in %s only when it is the answer record', (_case, file) => {
    const files = { plan, scopeRuns: `${scopeRuns('core/**')}${scopeRuns('core/**', 'daemon/**')}`, gitChanges: 'daemon/src/main.ts\0' }
    const [offer] = buildSnapshot(files, now).queue.filter(({ type }) => type === 'widening')
    const approval = JSON.stringify({ id: offer?.id, at: '2026-12-10T11:00:00Z', answer: 'Approve' })
    const snapshot = buildSnapshot({ ...files, [file]: `${approval}\n` }, now)
    const listed = snapshot.queue.filter(({ step }) => step === null).map(({ type, text }) => [type, text])
    expect(listed).toStrictEqual(
      file === 'answerRecord' ? [] : [['widening', 'daemon/**'], ['out_of_scope', 'daemon/src/main.ts']],
    )
  })

  it('lists nothing out of scope without a recorded scope, or without the changes git lists', () => {
    expect(outOfScopeTexts(buildSnapshot({ plan, gitChanges: 'daemon/src/main.ts\0' }, now))).toStrictEqual([])
    expect(outOfScopeTexts(buildSnapshot({ plan, scopeRuns: scopeRuns('core/**') }, now))).toStrictEqual([])
  })

  it('lists nothing out of scope and gives the record error when the record cannot be trusted', () => {
    const snapshot = buildSnapshot({ plan, scopeRuns: 'not json\n', gitChanges: 'daemon/src/main.ts\0' }, now)
    expect(outOfScopeTexts(snapshot)).toStrictEqual([])
    expect(snapshot.errors).toStrictEqual([{ file: 'scope-runs', location: 1, field: null, message: 'is not valid JSON' }])
  })

  it('gives the error of a git output past the file cap', () => {
    const gitChanges = Array.from({ length: 1001 }, (_, index) => `core/${index}\0`).join('')
    const snapshot = buildSnapshot({ plan, scopeRuns: scopeRuns('core/**'), gitChanges }, now)
    expect(snapshot.errors.map(({ file }) => file)).toStrictEqual(['git-changes'])
  })

  // scenario-drift S1: the .feature diff git gave lists a changed scenario after the out_of_scope items, with its error.
  it('lists a changed scenario of the .feature diff as an issue-level out_of_spec item after the out_of_scope items', () => {
    const featureDiff = [
      'diff --git a/f.feature b/f.feature',
      '--- a/f.feature',
      '+++ b/f.feature',
      '@@ -1,3 +1,3 @@',
      ' @scenario:S4',
      ' Scenario: s',
      '-  Then old',
      '+  Then new',
      '',
    ].join('\n')
    const snapshot = buildSnapshot(
      { plan, scopeRuns: scopeRuns('core/**'), gitChanges: 'daemon/x.ts\0f.feature\0', featureDiff },
      now,
    )
    expect(snapshot.queue.map(({ type, step, text }) => [type, step, text])).toStrictEqual([
      ['added_step', 's3', 'Design'],
      ['out_of_scope', null, 'daemon/x.ts'],
      ['out_of_scope', null, 'f.feature'],
      ['out_of_spec', null, 'f.feature, scenario S4: a step changed'],
    ])
    expect(snapshot.queue[3]?.id).toBe(`drift:out_of_spec:${digestOf('f.feature\0S4')}`)
    expect(snapshot.errors).toStrictEqual([])
    const tooLong = buildSnapshot({ plan, scopeRuns: scopeRuns('core/**'), gitChanges: '', featureDiff: 'x'.repeat(1_048_577) }, now)
    expect(tooLong.errors.map(({ file }) => file)).toStrictEqual(['git-changes'])
  })
})

describe('buildSnapshot with the standard step titles', () => {
  const plan = planText(
    step({ status: 'in_progress' }),
    step({ id: '8', title: 'Documentation capture', origin: 'proposed' }),
    step({ id: '9', title: 'Refactor the logger', origin: 'proposed' }),
  )

  const listedSteps = (snapshot: Snapshot): (string | null)[] => snapshot.queue.map((item) => item.step)

  it('lists no proposed step whose title the standard steps file holds, and gives no error', () => {
    const snapshot = buildSnapshot({ plan, standardSteps: JSON.stringify({ titles: ['Documentation capture'] }) }, now)
    expect(listedSteps(snapshot)).toStrictEqual(['9'])
    expect(snapshot.errors).toStrictEqual([])
  })

  it.each([
    ['no standard steps file is given', {}, []],
    ['the file is missing', { standardSteps: { unavailable: 'missing' } }, []],
    [
      'the file cannot be read',
      { standardSteps: { unavailable: 'unreadable' } },
      [{ file: 'standard-steps.json', location: null, field: null, message: 'cannot be read' }],
    ],
    [
      'the file is too large',
      { standardSteps: { unavailable: 'too-large' } },
      [{ file: 'standard-steps.json', location: null, field: null, message: 'exceeds 1048576 characters' }],
    ],
  ] as const)('lists every proposed step when %s, with its errors', (_, files, errors) => {
    const snapshot = buildSnapshot({ plan, ...files }, now)
    expect(listedSteps(snapshot)).toStrictEqual(['8', '9'])
    expect(snapshot.errors).toStrictEqual(errors)
  })

  // The file is the operator's, but nothing stops another process writing it: its shape is checked.
  it.each([
    ['no titles', '{}'],
    ['titles that are a string', '{"titles":"Documentation capture"}'],
    ['a title that is not a string', '{"titles":["Documentation capture",1]}'],
    ['titles that are an object', '{"titles":{"length":1,"0":"Documentation capture"}}'],
    ['null', 'null'],
    ['an array', '["Documentation capture"]'],
    ['text that is not JSON', '{"titles":['],
  ])('lists every proposed step and gives one error when the file holds %s', (_, standardSteps) => {
    const snapshot = buildSnapshot({ plan, standardSteps }, now)
    expect(listedSteps(snapshot)).toStrictEqual(['8', '9'])
    expect(snapshot.errors).toStrictEqual([
      { file: 'standard-steps.json', location: null, field: null, message: 'must be a JSON object whose titles are an array of strings' },
    ])
  })
})

describe('summaryOf', () => {
  const summaryStep = (overlay: Partial<SummaryStep> = {}): SummaryStep => ({
    id: 's1',
    title: 'Step 1',
    status: 'todo',
    origin: 'planned',
    timeSpent: null,
    facts: [],
    ...overlay,
  })

  const summaryInput = (overrides: Partial<SummaryInput> = {}): SummaryInput => ({
    steps: [],
    currentStepId: null,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    ...overrides,
  })

  const waitOf = (minutes: number) => ({ milliseconds: minutes * 60_000, label: 'ignored' })

  it('summarizes proven status, evidence counts and the waiting sentence', () => {
    const planned = [
      summaryStep({ id: 's1', facts: [{ origin: 'declared' }] }),
      summaryStep({ id: 's2', status: 'done', facts: [{ origin: 'verified' }, { origin: 'contradicted' }] }),
      summaryStep({ id: 's3', facts: [{ origin: 'verified' }] }),
      summaryStep({ id: 's4', title: 'Implementation', status: 'in_progress', timeSpent: waitOf(38) }),
      summaryStep({ id: 's5' }),
      summaryStep({ id: 's6' }),
      summaryStep({ id: 's7' }),
    ]
    const proposed = summaryStep({ id: 'p1', origin: 'proposed' })
    const summary = summaryOf(
      summaryInput({
        steps: [...planned, proposed],
        currentStepId: 's4',
        scenarios: { green: 3, total: 5 },
        queue: [68, 50, 20, 5].map((minutes) => ({ waitingTime: waitOf(minutes) })),
      }),
    )
    expect(summary).toEqual({
      segments: ['todo', 'contradicted', 'todo', 'in_progress', 'todo', 'todo', 'todo'],
      stepPosition: 'Step 4 of 7',
      stepTitle: 'Implementation',
      stepTime: '38 min',
      scenarios: '3 of 5 scenarios green (verified)',
      contradictedClaims: '1 claim contradicted',
      proposedSteps: '1 proposed step',
      waiting: '4 decisions are waiting for you, the oldest for 68 min.',
    })
  })

  it('leaves unavailable evidence lines out and says nothing is waiting', () => {
    const summary = summaryOf(
      summaryInput({
        steps: [summaryStep({ id: 's1' }), summaryStep({ id: 's2', title: 'Build' })],
      }),
    )
    expect(summary).toEqual({
      segments: ['todo', 'todo'],
      waiting: 'Nothing is waiting for you.',
    })
  })

  it('pluralizes contradicted claims and proposed steps', () => {
    const summary = summaryOf(
      summaryInput({
        steps: [
          summaryStep({ id: 's1', origin: 'proposed' }),
          summaryStep({ id: 's2', origin: 'proposed' }),
          summaryStep({ id: 's3', status: 'done', facts: [{ origin: 'contradicted' }, { origin: 'contradicted' }] }),
        ],
      }),
    )
    expect(summary).toEqual({
      segments: ['contradicted'],
      contradictedClaims: '2 claims contradicted',
      proposedSteps: '2 proposed steps',
      waiting: 'Nothing is waiting for you.',
    })
  })

  it('counts only an unapproved proposed step and places the current visible step', () => {
    const summary = summaryOf(
      summaryInput({
        steps: [
          summaryStep({ id: 's1' }),
          summaryStep({ id: 's2', title: 'Approved', origin: 'proposed', status: 'in_progress', timeSpent: waitOf(1) }),
          summaryStep({ id: 's3', origin: 'proposed' }),
          summaryStep({ id: 's4', origin: 'proposed', status: 'done' }),
        ],
        currentStepId: 's2',
      }),
    )
    expect(summary).toEqual({
      segments: ['todo', 'in_progress', 'done'],
      stepPosition: 'Step 2 of 3',
      stepTitle: 'Approved',
      stepTime: '1 min',
      proposedSteps: '1 proposed step',
      waiting: 'Nothing is waiting for you.',
    })
  })

  it('drops the time line when the current step has no readable time', () => {
    const summary = summaryOf(
      summaryInput({
        steps: [summaryStep({ id: 's1', title: 'Design' })],
        currentStepId: 's1',
      }),
    )
    expect(summary).toEqual({
      segments: ['todo'],
      stepPosition: 'Step 1 of 1',
      stepTitle: 'Design',
      waiting: 'Nothing is waiting for you.',
    })
  })

  it('gives no position when the current step is an unapproved proposed step', () => {
    const summary = summaryOf(
      summaryInput({
        steps: [summaryStep({ id: 'p1', origin: 'proposed' })],
        currentStepId: 'p1',
      }),
    )
    expect(summary).toEqual({
      segments: [],
      proposedSteps: '1 proposed step',
      waiting: 'Nothing is waiting for you.',
    })
  })

  it('leaves the waiting line out when the requests cannot be read', () => {
    const summary = summaryOf(
      summaryInput({
        steps: [summaryStep()],
        queue: [{ waitingTime: waitOf(12) }],
        requestsUnreadable: true,
      }),
    )
    expect(summary).toEqual({ segments: ['todo'] })
  })
})

describe('buildSnapshot summary field', () => {
  it('carries the summary of a readable plan with its scenarios', () => {
    const plan = planText(
      step({ id: 's1', title: 'Design' }),
      step({ id: 's2', title: 'Implementation', status: 'in_progress', startedAt: '2026-10-22T10:00:00Z' }),
      step({ id: 's3', title: 'Review', origin: 'proposed' }),
    )
    const cucumber = JSON.stringify({
      at: now.toISOString(),
      tool: 'cucumber-js',
      step: 's2',
      attachment: 'role',
      role: 'dev-a',
      roleFrom: 'agent',
      passed: 3,
      total: 5,
      failedSuites: 0,
    })
    const snapshot = buildSnapshot(
      { plan, verifiedFacts: { entries: [{ step: 's2', text: cucumber }], unattached: [], errors: [] } },
      now,
    )
    expect(snapshot.summary).toEqual({
      segments: ['todo', 'in_progress'],
      stepPosition: 'Step 2 of 2',
      stepTitle: 'Implementation',
      stepTime: '38 min',
      scenarios: '3 of 5 scenarios green (verified)',
      proposedSteps: '1 proposed step',
      waiting: '1 decision is waiting for you.',
    })
    expect(snapshot.verdict).toBe(
      'Step 2 of 2, Implementation for 38 min; 3 of 5 scenarios green (verified); 1 decision is waiting for you.',
    )
  })

  it.each([{ unavailable: 'missing' }, { unavailable: 'unreadable' }] as const)(
    'leaves the summary out when the plan is %s',
    (plan) => {
      expect(buildSnapshot({ plan }, now).summary).toBeUndefined()
    },
  )
})
