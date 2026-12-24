import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { mock } from 'node:test'
import { act } from 'react'
import { answerRequestRpc } from '../../panel/shared/answer-rpc.ts'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc.ts'
import { getRunningAgentsRpc, selectAgentRpc } from '../../panel/shared/agent-selection-rpc.ts'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { decisionOf, openPanel, stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const NOW = new Date('2026-12-24T12:00:00Z')

const snapshotOf = (options: readonly string[] = []) =>
  buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#403',
        title: 'Operator focus',
        steps: [stepOf('s1', 'Answer the request', 'in_progress', '2026-12-24T11:00:00Z')],
      }),
      requests: JSON.stringify({
        id: 'r-1',
        at: '2026-12-24T11:00:00Z',
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: 'Which database?',
        options,
        blocking: true,
      }),
    },
    NOW,
  )

Given(
  'a compact panel with a summary, a pending request, agent choices, an issue card and an Agents card',
  function (this: PanelWorld): void {
    const snapshot = snapshotOf()
    assert.ok(snapshot.summary !== undefined)
    assert.ok(snapshot.agents !== undefined && snapshot.agents.length > 0)
    assert.equal(snapshot.queue.length, 1)
    this.compact = true
    this.daemon = {
      [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }),
      [getRunningAgentsRpc.name]: async () => ({
        kind: 'running-agents',
        choices: [{ workspaceId: 'w7', label: 'Running agent · w7', state: 'running' }],
      }),
      [getActiveIssuesRpc.name]: async () => ({
        kind: 'active-issues',
        scope: 'current-project',
        entries: [{ workspaceId: 'w8', snapshot: { ...snapshot, title: 'Issue card title' }, attention: 'progressing' }],
        omittedActiveIssues: 0,
        attentionRefresh: 'poll',
      }),
    }
  },
)

Then(
  'the summary and To decide render above the agent picker, issue card and Agents card',
  function (this: PanelWorld): void {
    const texts = this.panel.texts()
    const summaryAt = texts.indexOf('Operator focus')
    const toDecideAt = texts.indexOf('To decide')
    assert.ok(summaryAt >= 0, JSON.stringify(texts))
    assert.ok(toDecideAt > summaryAt, JSON.stringify(texts))
    for (const text of ['Running agent · w7', 'Issue card title', 'Agents']) {
      assert.ok(texts.indexOf(text) > toDecideAt, `${text} in ${JSON.stringify(texts)}`)
    }
  },
)

type PlaceWorld = PanelWorld & { before?: string[] }

const STEP_TITLE = 'Answer the request'
const STEP_HEADING = `Step 1 · ${STEP_TITLE}`

const onCompactSnapshot = (world: PanelWorld): void => {
  const snapshot = snapshotOf()
  assert.ok(snapshot.summary !== undefined)
  world.compact = true
  world.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
}

const openCompactPlan = async (world: PanelWorld): Promise<void> => {
  onCompactSnapshot(world)
  await openPanel(world)
  await world.panel.press('Open plan and decisions')
}

const openCompactStep = async (world: PanelWorld): Promise<void> => {
  await openCompactPlan(world)
  await world.panel.press(STEP_TITLE)
  assert.ok(world.panel.texts().includes(STEP_HEADING), JSON.stringify(world.panel.texts()))
}

Given('the last snapshot with a step selected and the plan open', async function (this: PlaceWorld): Promise<void> {
  await openCompactStep(this)
  this.before = this.panel.texts()
})

When('one poll fails', async function (this: PanelWorld): Promise<void> {
  this.snapshotUnreachable = true
  await act(async () => {
    mock.timers.tick(2_000)
  })
})

Then('the last snapshot stays on screen with a {string} banner', function (this: PanelWorld, banner: string): void {
  const texts = this.panel.texts()
  assert.ok(texts.includes('Operator focus'), JSON.stringify(texts))
  assert.ok(
    texts.some((text) => text.includes(banner)),
    JSON.stringify(texts),
  )
})

Then('the selected step and opened plan are unchanged', function (this: PlaceWorld): void {
  const texts = this.panel.texts().filter((text) => !text.includes('Retrying'))
  assert.deepEqual(texts, this.before)
})

Given('a compact full plan with a step open', async function (this: PanelWorld): Promise<void> {
  await openCompactStep(this)
})

When('the operator taps that step again', async function (this: PanelWorld): Promise<void> {
  await this.panel.press(STEP_TITLE)
})

Then('the step detail closes and the full plan stays open', function (this: PanelWorld): void {
  const texts = this.panel.texts()
  assert.ok(!texts.includes(STEP_HEADING), JSON.stringify(texts))
  assert.ok(!texts.includes('Open plan and decisions'), JSON.stringify(texts))
  assert.ok(this.panel.textsIn('plan-steps-row').includes(STEP_TITLE), JSON.stringify(texts))
})

Given('a compact full plan open', async function (this: PanelWorld): Promise<void> {
  await openCompactPlan(this)
})

Then('the summary shows and the plan closes', function (this: PanelWorld): void {
  const texts = this.panel.texts()
  assert.ok(texts.includes('Open plan and decisions'), JSON.stringify(texts))
  assert.ok(!texts.includes('Back to summary') && !texts.includes('In progress'), JSON.stringify(texts))
})

Given('a compact summary with a pending request', async function (this: PanelWorld): Promise<void> {
  onCompactSnapshot(this)
  await openPanel(this)
})

Then('the opened plan renders before To decide', function (this: PanelWorld): void {
  const texts = this.panel.texts()
  const planAt = texts.indexOf('In progress')
  assert.ok(planAt >= 0 && planAt < texts.indexOf('To decide'), JSON.stringify(texts))
})

type OperatorFocusWorld = PanelWorld & { releaseAnswer?: (reply: unknown) => void }

type LongViewWorld = PanelWorld & { longLine?: string }

const LONG_TEXT = `${'Every word of this text matters. '.repeat(10)}END`

const longViewSnapshot = () =>
  buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#404',
        title: 'Operator focus',
        steps: [stepOf('s1', 'Answer the request', 'in_progress', '2026-12-24T11:00:00Z')],
      }),
      requests: JSON.stringify({
        id: 'r-1',
        at: '2026-12-24T11:00:00Z',
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: LONG_TEXT,
        options: [],
        blocking: true,
      }),
      decisions: JSON.stringify(decisionOf('s1', 'Use zod', LONG_TEXT)),
    },
    NOW,
  )

const LINE_PREFIX = { 'pending request text': 'Request: ', 'decision reason in the step detail': 'Why: ' } as const
type LongView = keyof typeof LINE_PREFIX

Given(
  /^a (pending request text|decision reason in the step detail) longer than 200 characters$/,
  async function (this: LongViewWorld, view: LongView): Promise<void> {
    const snapshot = longViewSnapshot()
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
    await openPanel(this)
    this.longLine = `${LINE_PREFIX[view]}${LONG_TEXT}`
    assert.ok(!this.panel.texts().includes(this.longLine), JSON.stringify(this.panel.texts()))
    // The request card's toggle comes first on screen: open it, so the next "Show more" is the reason's.
    if (view === 'decision reason in the step detail') await this.panel.press('Show more')
  },
)

When(
  /^the operator expands the (?:pending request text|decision reason in the step detail)$/,
  async function (this: PanelWorld): Promise<void> {
    await this.panel.press('Show more')
  },
)

Then('the entire text is readable', function (this: LongViewWorld): void {
  assert.ok(this.panel.texts().includes(this.longLine as string), JSON.stringify(this.panel.texts()))
})

Given('step 3 titled {string} with contradicted facts and decisions', async function (this: PanelWorld, title: string): Promise<void> {
  const built = buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#404',
        title: 'Operator focus',
        steps: [stepOf('s1', 'Design'), stepOf('s2', 'Plan'), stepOf('s3', title)],
      }),
      decisions: JSON.stringify(decisionOf('s3', 'Use zod')),
    },
    NOW,
  )
  const facts = [
    { origin: 'verified', source: 'vitest', label: '3 of 5 passed' },
    { origin: 'contradicted', source: 'vitest', label: 'Marked done, but the latest run failed' },
  ] as const
  const snapshot = { ...built, steps: built.steps.map((step) => (step.id === 's3' ? { ...step, facts } : step)) }
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  this.expectedStep = title
  await openPanel(this)
})

When('the operator opens the step', async function (this: PanelWorld): Promise<void> {
  await this.panel.press(this.expectedStep)
})

Then('the detail is headed {string}', function (this: PanelWorld, heading: string): void {
  const detail = this.panel.textsIn('step-detail')
  assert.equal(detail[0], heading, JSON.stringify(detail))
  assert.equal(this.panel.textPropsOf(heading).accessibilityRole, 'header')
})

Then('contradicted facts list before decisions', function (this: PanelWorld): void {
  const detail = this.panel.textsIn('step-detail')
  const contradictedAt = detail.indexOf('Contradicted')
  assert.ok(contradictedAt >= 0 && contradictedAt < detail.indexOf('Use zod'), JSON.stringify(detail))
  assert.ok(detail.indexOf('Verified') > detail.indexOf('Use zod'), JSON.stringify(detail))
})

const openWithAnswer = async (world: PanelWorld, answer: string): Promise<void> => {
  const snapshot = snapshotOf()
  world.daemon = { ...world.daemon, [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(world)
  await world.panel.changeText('answer-r-1', answer)
}

Given('a pending request with a valid answer', async function (this: OperatorFocusWorld): Promise<void> {
  this.daemon = {
    [answerRequestRpc.name]: async () =>
      new Promise((resolve) => {
        this.releaseAnswer = resolve
      }),
  }
  await openWithAnswer(this, 'Use Postgres')
})

When('the operator sends the answer', async function (this: PanelWorld): Promise<void> {
  await this.panel.pressId('send-r-1')
})

Then('the button reads "Sending…" while the send is pending', function (this: PanelWorld): void {
  assert.ok(this.panel.texts().includes('Sending…'), JSON.stringify(this.panel.texts()))
})

Then('once answered the button is disabled', async function (this: OperatorFocusWorld): Promise<void> {
  const release = this.releaseAnswer
  assert.ok(release !== undefined)
  await act(async () => {
    release({ kind: 'answered', delivered: true })
  })
  assert.equal(this.panel.propsOf('send-r-1').disabled, true)
})

Given('a pending request with a blank answer', async function (this: PanelWorld): Promise<void> {
  this.daemon = {
    [answerRequestRpc.name]: async (input) => {
      this.answers = [...(this.answers ?? []), input]
      return { kind: 'answered', delivered: true }
    },
  }
  await openWithAnswer(this, '   ')
})

When('the operator presses Send', async function (this: PanelWorld): Promise<void> {
  await this.panel.pressId('send-r-1')
})

Then('no answer is saved for the request', function (this: PanelWorld): void {
  assert.deepEqual(this.answers ?? [], [])
})

Then('the answer field remains editable', function (this: PanelWorld): void {
  assert.notEqual(this.panel.propsOf('answer-r-1').editable, false)
  assert.equal(this.panel.valueOf('answer-r-1'), '   ')
})

Given('a pending request with two offered options', async function (this: PanelWorld): Promise<void> {
  const snapshot = snapshotOf(['Option A', 'Option B'])
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(this)
})

When('the operator picks one option', async function (this: PanelWorld): Promise<void> {
  await this.panel.press('Option B')
})

Then('that option is marked selected', function (this: PanelWorld): void {
  assert.deepEqual(this.panel.pressablePropsOf('Option B').accessibilityState, { selected: true })
  assert.deepEqual(this.panel.pressablePropsOf('Option A').accessibilityState, { selected: false })
})

Given('a phone with its keyboard open and a valid answer entered', async function (this: PanelWorld): Promise<void> {
  this.compact = true
  const now = new Date('2026-12-24T12:00:00Z')
  this.now = now
  const snapshot = buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#403',
        title: 'Operator focus',
        steps: [stepOf('s1', 'Answer the request', 'in_progress', '2026-12-24T11:00:00Z')],
      }),
      requests: JSON.stringify({
        id: 'r-1',
        at: '2026-12-24T11:00:00Z',
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: 'Which database?',
        options: [],
        blocking: true,
      }),
    },
    now,
  )
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(this)
  await this.panel.changeText('answer-r-1', 'Use Postgres')
})

When('the operator taps Send once', async function (this: PanelWorld): Promise<void> {
  assert.equal(this.panel.propsOf('panel-scroll').keyboardShouldPersistTaps, 'handled')
  await this.panel.pressId('send-r-1')
  this.texts = this.panel.texts()
})

Then('one answer is saved and its reply is shown', function (this: PanelWorld): void {
  assert.deepEqual(this.answers, [{ workspaceId: 'w1', requestId: 'r-1', answer: 'Use Postgres' }])
  assert.ok(this.texts.includes('Answer sent.'), JSON.stringify(this.texts))
})

Given('a step with {int} contradicted claims', function (this: PanelWorld, count: number): void {
  const built = snapshotOf()
  const facts = Array.from({ length: count }, (_, at) => ({
    origin: 'contradicted' as const,
    source: 'vitest',
    label: `Claim ${at + 1} failed`,
  }))
  const snapshot = { ...built, steps: built.steps.map((step) => ({ ...step, facts })) }
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

When('the operator opens the plan', async function (this: PanelWorld): Promise<void> {
  await openPanel(this)
})

Then("the step's contradiction pill reads {string}", function (this: PanelWorld, label: string): void {
  const row = this.panel.textsIn('plan-steps-row')
  assert.ok(row.includes(label), JSON.stringify(row))
})

Given('a compact summary with upcoming, in-progress, done and contradicted step segments', function (this: PanelWorld): void {
  const built = snapshotOf()
  assert.ok(built.summary !== undefined)
  const segments = ['todo', 'in_progress', 'done', 'contradicted'] as const
  const snapshot = { ...built, summary: { ...built.summary, segments } }
  this.compact = true
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

type SegmentElement = { props: { style: Record<string, unknown>; accessible?: boolean; accessibilityLabel?: string } }

const segmentsOf = (world: PanelWorld): SegmentElement[] =>
  world.panel.propsOf('mobile-step-segments').children as SegmentElement[]

Then('the segments differ by shape or pattern as well as colour', function (this: PanelWorld): void {
  const shapes = segmentsOf(this).map(({ props }) => {
    const { backgroundColor, borderColor, ...shape } = props.style
    return JSON.stringify(shape)
  })
  assert.equal(new Set(shapes).size, 4, JSON.stringify(shapes))
})

Then('each segment has an accessibility label naming its step and status', function (this: PanelWorld): void {
  const segments = segmentsOf(this)
  assert.deepEqual(
    segments.map(({ props }) => props.accessibilityLabel),
    ['Step 1: Upcoming', 'Step 2: In progress', 'Step 3: Done', 'Step 4: Contradicted'],
  )
  assert.ok(segments.every(({ props }) => props.accessible === true))
})

const requestLineOf = (id: string, blocking: boolean): string =>
  JSON.stringify({
    id,
    at: '2026-12-24T11:00:00Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: `Question ${id}`,
    blocking,
  })

const glancePlan = (): string =>
  JSON.stringify({
    issue: '#407',
    title: 'Operator focus',
    steps: [stepOf('s1', STEP_TITLE, 'in_progress', '2026-12-24T11:00:00Z')],
  })

// The blocking request comes last, so the marker beside the heading cannot be the first card's own.
Given('3 pending requests, one of them blocking', function (this: PanelWorld): void {
  const requests = [requestLineOf('r-1', false), requestLineOf('r-2', false), requestLineOf('r-3', true)].join('\n')
  const snapshot = buildSnapshot({ plan: glancePlan(), requests }, NOW)
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

Then('{string} sits beside {string}', function (this: PanelWorld, count: string, heading: string): void {
  const row = this.panel.propsOf('to-decide-heading').style as { flexDirection?: string }
  assert.equal(row.flexDirection, 'row')
  assert.deepEqual(this.panel.textsIn('to-decide-heading').slice(0, 2), [heading, count])
})

Then('{string} appears first in a warning colour', function (this: PanelWorld, marker: string): void {
  const section = this.panel.textsIn('to-decide')
  const firstRequestAt = section.findIndex((text) => text.startsWith('Request: '))
  const markerAt = section.indexOf(marker)
  assert.ok(markerAt >= 0 && markerAt < firstRequestAt, JSON.stringify(section))
  const style = this.panel.textPropsOf(marker).style as { backgroundColor?: string }
  assert.equal(style.backgroundColor, '#fa0')
})

Given('a plan with a current step, verified scenario evidence and pending requests', function (this: PanelWorld): void {
  const text = JSON.stringify({
    at: NOW.toISOString(),
    tool: 'cucumber-js',
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    passed: 3,
    total: 5,
    failedSuites: 0,
  })
  const snapshot = buildSnapshot(
    {
      plan: glancePlan(),
      requests: [requestLineOf('r-1', false), requestLineOf('r-2', true)].join('\n'),
      verifiedFacts: { entries: [{ step: 's1', text }], unattached: [], errors: [] },
    },
    NOW,
  )
  this.snapshotReply = { kind: 'snapshot', snapshot }
  this.daemon = { [getSnapshotRpc.name]: async () => this.snapshotReply }
})

Then('the verdict is one punctuated sentence', function (this: PanelWorld): void {
  const [verdict = ''] = this.panel.textsIn('panel-verdict')
  assert.match(verdict, /^Step 1 of 1, [^.]+\.$/)
})

Then(
  'its scenarios clause includes {string} and comes before its waiting clause, matching the summary wording',
  function (this: PanelWorld, suffix: string): void {
    const { snapshot } = this.snapshotReply as { snapshot: ReturnType<typeof buildSnapshot> }
    const { scenarios = '', waiting = '' } = snapshot.summary ?? {}
    assert.ok(scenarios.endsWith(suffix) && waiting !== '', JSON.stringify(snapshot.summary))
    const [verdict = ''] = this.panel.textsIn('panel-verdict')
    assert.ok(verdict.endsWith(`; ${scenarios}; ${waiting}`), verdict)
  },
)

type ViewReading = { texts: string[]; labels: string[]; colors: Record<string, unknown> }
type ViewsWorld = PanelWorld & { views?: { compact: ViewReading; wide: ViewReading } }

Given('a running dev-a step in progress beside a step with a contradicted claim', function (this: PanelWorld): void {
  const built = buildSnapshot(
    {
      plan: JSON.stringify({
        issue: '#408',
        title: 'Operator focus',
        steps: [
          stepOf('s1', 'Design', 'done'),
          stepOf('s2', 'Build', 'in_progress', '2026-12-24T11:00:00Z'),
          stepOf('s3', 'Ship'),
        ],
      }),
      decisions: JSON.stringify(decisionOf('s1', 'Use zod')),
    },
    NOW,
    'running',
  )
  assert.ok(built.summary !== undefined)
  const facts = [{ origin: 'contradicted', source: 'vitest', label: 'Marked done, but the latest run failed' }] as const
  const snapshot = {
    ...built,
    steps: built.steps.map((step) => (step.id === 's1' ? { ...step, facts } : step)),
    summary: {
      ...built.summary,
      segments: ['contradicted', 'in_progress', 'todo'] as const,
      contradictedClaims: '1 claim contradicted',
    },
  }
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

const styleOfText = (world: PanelWorld, text: string): Record<string, unknown> =>
  world.panel.textPropsOf(text).style as Record<string, unknown>

// The first 'Running' and 'Dev A' on screen belong to the step row on compact and to the Agents card on wide.
const sharedColorsOf = (world: PanelWorld): Record<string, unknown> => {
  const markers = world.panel.hostStyles().filter(({ style }) => style.width === 14)
  return {
    role: styleOfText(world, 'Dev A').color,
    agentRole: styleOfText(world, 'Agent: Dev A').color,
    state: styleOfText(world, 'Running').color,
    inProgress: markers[1]?.style.backgroundColor,
    todo: markers[2]?.style.borderColor,
    claimPill: styleOfText(world, '1 claim contradicted').backgroundColor,
    badge: styleOfText(world, 'Contradicted').borderColor,
  }
}

const readingOf = (world: PanelWorld): ViewReading => ({
  texts: world.panel.texts(),
  labels: [],
  colors: sharedColorsOf(world),
})

When('the operator reads it on the compact and the wide view', async function (this: ViewsWorld): Promise<void> {
  this.compact = true
  await openPanel(this)
  const segments = segmentsOf(this)
  const summary = {
    labels: segments.map(({ props }) => String(props.accessibilityLabel)),
    contradictedSegment: segments[0]?.props.style.backgroundColor,
    inProgressSegment: segments[1]?.props.style.backgroundColor,
    todoSegment: segments[2]?.props.style.backgroundColor,
    contradictedLine: styleOfText(this, '1 claim contradicted').color,
  }
  await this.panel.press('Open plan and decisions')
  await this.panel.press('Design')
  const compact = readingOf(this)
  const { labels, ...summaryColors } = summary
  compact.labels = labels
  compact.colors = { ...compact.colors, ...summaryColors }
  await this.panel.unmount()
  mock.timers.reset()
  this.compact = false
  await openPanel(this)
  await this.panel.press('Design')
  this.views = { compact, wide: readingOf(this) }
})

Then('role, status and contradiction read with the same labels on both views', function (this: ViewsWorld): void {
  const views = this.views as NonNullable<ViewsWorld['views']>
  assert.deepEqual(views.compact.labels, ['Step 1: Contradicted', 'Step 2: In progress', 'Step 3: Upcoming'])
  for (const { texts } of [views.compact, views.wide]) {
    for (const text of ['Agent: Dev A', 'Running', 'In progress', 'Upcoming', '1 claim contradicted', 'Contradicted']) {
      assert.ok(texts.includes(text), `${text} in ${JSON.stringify(texts)}`)
    }
    // The Agents card and the step detail.
    assert.equal(texts.filter((text) => text === 'Dev A').length, 2, JSON.stringify(texts))
    assert.ok(!texts.includes('dev-a') && !texts.includes('running'), JSON.stringify(texts))
  }
})

Then(
  'each of them keeps one colour across summary, step row, step detail and Agents card',
  function (this: ViewsWorld): void {
    const { compact, wide } = this.views as NonNullable<ViewsWorld['views']>
    const shared = {
      role: '#fff',
      agentRole: '#fff',
      state: '#aaa',
      inProgress: '#08f',
      todo: '#aaa',
      claimPill: '#f00',
      badge: '#f00',
    }
    assert.deepEqual(wide.colors, shared)
    assert.deepEqual(compact.colors, {
      ...shared,
      contradictedSegment: '#f00',
      inProgressSegment: '#08f',
      todoSegment: '#aaa',
      contradictedLine: '#f00',
    })
  },
)

Given('a workspace whose plan.json is rejected as malformed', function (this: PanelWorld): void {
  const snapshot = buildSnapshot({ plan: '{ not json' }, NOW)
  assert.equal(snapshot.issue, null)
  assert.ok(snapshot.errors.some(({ file }) => file === 'plan.json'))
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

Then('the plan error renders at the top with what to fix', function (this: PanelWorld): void {
  const texts = this.panel.texts()
  assert.deepEqual(
    texts.slice(0, 3),
    ['No active issues.', 'Snapshot errors', 'Fix .agent-flow/plan.json: correct what each line below names.'],
    JSON.stringify(texts),
  )
  assert.ok(texts[3]?.startsWith('plan.json · '), JSON.stringify(texts))
})

Given('an unreadable workspace', function (this: PanelWorld): void {
  const refused = async () => ({ kind: 'refused', reason: 'unknown-worktree' })
  this.daemon = { [getSnapshotRpc.name]: refused, [getActiveIssuesRpc.name]: refused }
})

Then('{string} shows exactly once', function (this: PanelWorld, message: string): void {
  const texts = this.panel.texts()
  assert.equal(texts.filter((text) => text === message).length, 1, JSON.stringify(texts))
})

Given('a wide panel with a title, a verdict, a pending request and an Agents card', function (this: PanelWorld): void {
  const snapshot = snapshotOf()
  assert.ok(snapshot.verdict !== undefined && snapshot.agents !== undefined && snapshot.agents.length > 0)
  this.compact = false
  this.snapshotReply = { kind: 'snapshot', snapshot }
  this.daemon = { [getSnapshotRpc.name]: async () => this.snapshotReply }
})

// column-reverse draws the last child, the plan card, on top of the columns that hold To decide and the Agents card.
Then(
  'the title and verdict render above the Agents card and the Agents card sits under To decide',
  function (this: PanelWorld): void {
    assert.equal((this.panel.propsOf('plan-layout').style as { flexDirection?: string }).flexDirection, 'column-reverse')
    const layout = this.panel.textsIn('plan-layout')
    const columns = this.panel.textsIn('panel-columns')
    assert.deepEqual(layout.slice(0, columns.length), columns, JSON.stringify(layout))
    const planCard = layout.slice(columns.length)
    const [verdict = ''] = this.panel.textsIn('panel-verdict')
    assert.ok(planCard.includes('Operator focus') && planCard.includes(verdict), JSON.stringify(layout))
    const side = this.panel.textsIn('side-column')
    assert.equal(side[0], 'To decide', JSON.stringify(side))
    assert.ok(side.indexOf('Agents') > 0, JSON.stringify(side))
    assert.equal((this.panel.propsOf('side-column').style as { flexDirection?: string }).flexDirection, undefined)
    assert.equal(this.panel.texts().filter((text) => text === 'Agents').length, 1)
  },
)

const sevenTitles = Array.from({ length: 7 }, (_, at) => `Wide step ${at + 1}`)

Given('a wide panel with 7 steps', function (this: PanelWorld): void {
  const steps = sevenTitles.map((title, at) => stepOf(`s${at + 1}`, title))
  const snapshot = buildSnapshot({ plan: JSON.stringify({ issue: '#410', title: 'Operator focus', steps }) }, NOW)
  this.compact = false
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

type CellElement = { props: { style: { minWidth?: number } } }

Then('each step is at least 140 px wide and only the steps row scrolls', function (this: PanelWorld): void {
  const cells = this.panel.propsOf('plan-steps-row').children as CellElement[]
  assert.equal(cells.length, 7)
  for (const { props } of cells) assert.ok(Number(props.style.minWidth) >= 140, JSON.stringify(props.style))
  assert.equal(this.panel.hostStyles().filter(({ horizontal }) => horizontal === true).length, 1)
  const scroll = this.panel.propsOf('plan-steps-scroll')
  assert.equal(scroll.horizontal, true)
  // The row still fills the card when the steps fit.
  assert.deepEqual(scroll.contentContainerStyle, { flexGrow: 1 })
  const scrolled = this.panel.textsIn('plan-steps-scroll')
  assert.ok(sevenTitles.every((title) => scrolled.includes(title)), JSON.stringify(scrolled))
  assert.ok(!scrolled.includes('Operator focus') && !scrolled.includes('To decide'), JSON.stringify(scrolled))
  assert.notEqual(this.panel.propsOf('panel-scroll').horizontal, true)
})

type HeldWorld = PanelWorld & { rest?: Record<string, unknown>; held?: Record<string, unknown> }

const HELD_CONTENT = { step: STEP_TITLE, button: 'Send' } as const

Given('a wide panel with a step and a button', async function (this: PanelWorld): Promise<void> {
  const snapshot = snapshotOf()
  this.compact = false
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  await openPanel(this)
})

When(/^the operator presses and holds the (step|button)$/, function (this: HeldWorld, target: keyof typeof HELD_CONTENT): void {
  this.rest = this.panel.pressableStyleOf(HELD_CONTENT[target])
  this.held = this.panel.pressableStyleOf(HELD_CONTENT[target], true)
})

Then(/^the (?:step|button) shows a visible pressed state$/, function (this: HeldWorld): void {
  const { rest = {}, held = {} } = this
  assert.equal(rest.opacity, undefined, JSON.stringify(rest))
  assert.deepEqual(held, { ...rest, opacity: 0.6 })
})

const planOf = (title: string) =>
  buildSnapshot({ plan: JSON.stringify({ issue: '#409', title, steps: [stepOf('s1', `${title} step`)] }) }, NOW)

Given('an active issue card that says {string}', async function (this: PanelWorld, label: string): Promise<void> {
  this.daemon = {
    [getSnapshotRpc.name]: async (input) => ({
      kind: 'snapshot',
      snapshot: planOf((input as { workspaceId: string }).workspaceId === 'w8' ? 'Waiting issue' : 'Own issue'),
    }),
    [getActiveIssuesRpc.name]: async () => ({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [{ workspaceId: 'w8', snapshot: planOf('Card title'), attention: 'waiting_on_you' }],
      omittedActiveIssues: 0,
      attentionRefresh: 'poll',
    }),
  }
  await openPanel(this)
  assert.ok(this.panel.texts().includes(label), JSON.stringify(this.panel.texts()))
})

When('the operator presses the card', async function (this: PanelWorld): Promise<void> {
  await this.panel.press('Card title')
})

Then("the panel shows that issue's workspace and plan", function (this: PanelWorld): void {
  const texts = this.panel.texts()
  assert.ok(texts.includes('Waiting issue') && !texts.includes('Own issue'), JSON.stringify(texts))
  assert.ok(this.panel.textsIn('plan-steps-row').includes('Waiting issue step'), JSON.stringify(texts))
})

const agentOf = (workspaceId: string) => ({ workspaceId, label: `Running agent · ${workspaceId}`, state: 'running' as const })

Given('two running agents', function (this: PanelWorld): void {
  this.daemon = {
    [getRunningAgentsRpc.name]: async () => ({ kind: 'running-agents', choices: [agentOf('w7'), agentOf('w8')] }),
    [selectAgentRpc.name]: async () => ({ kind: 'selected', selection: agentOf('w7') }),
  }
})

When('the operator selects the first running agent', async function (this: PanelWorld): Promise<void> {
  await openPanel(this)
  await this.panel.press('Running agent · w7')
})

Then('the agent picker has a heading {string}', function (this: PanelWorld, heading: string): void {
  assert.equal(this.panel.textPropsOf(heading).accessibilityRole, 'header')
})

Then('every agent action has button role', function (this: PanelWorld): void {
  for (const action of ['Selected agent', 'Clear selection', 'Running agent · w8']) {
    assert.equal(this.panel.pressablePropsOf(action).accessibilityRole, 'button', action)
  }
})

Given('a selected agent and a choice no longer eligible', async function (this: PanelWorld): Promise<void> {
  let eligible = ['w7', 'w8']
  this.daemon = {
    [getRunningAgentsRpc.name]: async () => ({ kind: 'running-agents', choices: eligible.map(agentOf) }),
    [selectAgentRpc.name]: async (input) => {
      const { chosenWorkspaceId } = input as { chosenWorkspaceId: string }
      if (chosenWorkspaceId === 'w7') return { kind: 'selected', selection: agentOf('w7') }
      eligible = ['w7', 'w9']
      return { kind: 'refused', reason: 'ineligible-agent' }
    },
  }
  await openPanel(this)
  await this.panel.press('Running agent · w7')
})

When('the operator chooses it and selection is refused', async function (this: PanelWorld): Promise<void> {
  await this.panel.press('Running agent · w8')
})

Then('{string} shows', function (this: PanelWorld, message: string): void {
  assert.ok(this.panel.texts().includes(message), JSON.stringify(this.panel.texts()))
})

Then('the agent list refreshes with the current selection unchanged', function (this: PanelWorld): void {
  const texts = this.panel.texts()
  assert.ok(texts.includes('Running agent · w9') && !texts.includes('Running agent · w8'), JSON.stringify(texts))
  const selectedAt = texts.indexOf('Selected agent')
  assert.deepEqual(texts.slice(selectedAt, selectedAt + 3), ['Selected agent', 'Running agent · w7', 'running'])
})
