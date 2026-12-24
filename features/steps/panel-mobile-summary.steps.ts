import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { digestOf } from '@agent-flow/core/drift'
import { buildSnapshot, MAX_QUEUED_REQUESTS } from '@agent-flow/core/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { openedPanel } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

type SummaryWorld = PanelWorld & { summaryCurrentTitle?: string; summaryStepTitles?: readonly string[] }

const NOW = new Date('2026-12-01T12:00:00.000Z')
const STARTED_AT = '2026-12-01T11:22:00.000Z'
const OLDEST_AT = '2026-12-01T10:52:00.000Z'
const proposedId = 'p1'

type Counts = { readonly passed: number; readonly total: number; readonly failedSuites: number }

const factLine = (tool: string, step: string, counts: Counts): string =>
  JSON.stringify({
    at: NOW.toISOString(),
    tool,
    step,
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    ...counts,
  })

const planStep = (id: string, title: string, index: number): Record<string, unknown> => {
  const done = index === 1
  const current = index === 3
  return {
    id,
    title,
    role: 'dev-a',
    status: done ? 'done' : current ? 'in_progress' : 'todo',
    origin: 'planned',
    startedAt: done ? '2026-12-01T11:00:00.000Z' : current ? STARTED_AT : null,
    endedAt: done ? '2026-12-01T11:20:00.000Z' : null,
  }
}

const requestLine = (index: number): string =>
  JSON.stringify({
    id: `r-${index}`,
    at: OLDEST_AT,
    step: 's4',
    role: 'dev-a',
    type: 'question',
    text: `Question ${index}`,
    blocking: index === 1,
  })

// The proposed step is already answered in the daemon's answer record, so it is no longer a waiting decision.
const answerRecord = (): string =>
  JSON.stringify({ id: `drift:added_step:${digestOf(proposedId)}`, at: OLDEST_AT, answer: 'Approve' })

const compactSnapshot = () => {
  const titles = ['Discover', 'Architecture', 'Plan tests', 'Implementation', 'Build', 'Review', 'Ship']
  const steps = [
    ...titles.map((title, index) => planStep(`s${index + 1}`, title, index)),
    {
      id: proposedId,
      title: 'Add migration',
      role: 'dev-a',
      status: 'todo',
      origin: 'proposed',
      startedAt: null,
      endedAt: null,
    },
  ]
  return buildSnapshot(
    {
      plan: JSON.stringify({ issue: '#142', title: 'Magic link', steps }),
      verifiedFacts: {
        entries: [
          { step: 's2', text: factLine('vitest', 's2', { passed: 2, total: 5, failedSuites: 0 }) },
          { step: 's4', text: factLine('cucumber-js', 's4', { passed: 3, total: 5, failedSuites: 0 }) },
        ],
        unattached: [],
        errors: [],
      },
      requests: [1, 2, 3, 4].map(requestLine).join('\n'),
      answerRecord: answerRecord(),
    },
    NOW,
  )
}

Given(
  'compact issue {string} {string} has {int} planned steps, step {int} {string} at {int} min, {int} of {int} scenarios green, {int} contradicted claim, {int} proposed step and {int} pending requests, oldest waiting {int} min',
  function (
    this: SummaryWorld,
    issue: string,
    title: string,
    planned: number,
    currentPosition: number,
    currentTitle: string,
    elapsed: number,
    green: number,
    total: number,
    contradicted: number,
    proposed: number,
    pending: number,
    oldest: number,
  ): void {
    const snapshot = compactSnapshot()
    assert.equal(snapshot.issue, issue)
    assert.equal(snapshot.title, title)
    assert.equal(snapshot.currentStepId, `s${currentPosition}`)
    assert.equal(snapshot.steps[currentPosition - 1]?.title, currentTitle)
    assert.equal(snapshot.steps[currentPosition - 1]?.timeSpent?.milliseconds, elapsed * 60_000)
    assert.deepEqual(snapshot.scenarios, { green, total })
    assert.equal(snapshot.steps.filter((step) => step.origin !== 'proposed').length, planned)
    assert.equal(
      snapshot.steps.flatMap((step) => step.facts).filter((fact) => fact.origin === 'contradicted').length,
      contradicted,
    )
    assert.equal(snapshot.steps.filter((step) => step.origin === 'proposed').length, proposed)
    assert.equal(snapshot.errors.length, 0, JSON.stringify(snapshot.errors))
    assert.equal(snapshot.queue.length, pending)
    assert.equal(Math.floor((snapshot.queue[0]?.waitingTime?.milliseconds ?? 0) / 60_000), oldest)
    this.summaryCurrentTitle = currentTitle
    this.compact = true
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  },
)

Then(
  'the summary shows the issue and title, {int} step-status segments, {string}, {string}, {string}, {string}, {string}, {string} and {string}',
  function (
    this: SummaryWorld,
    segments: number,
    stepPosition: string,
    stepTitle: string,
    timeSpent: string,
    scenarios: string,
    contradicted: string,
    proposed: string,
    waiting: string,
  ): void {
    const summary = this.panel.textsIn('mobile-summary')
    assert.ok(summary.includes('#142'), JSON.stringify(summary))
    assert.ok(summary.includes('Magic link'), JSON.stringify(summary))
    assert.equal(this.panel.textGroupsIn('mobile-step-segment').length, segments, JSON.stringify(summary))
    for (const text of [stepPosition, stepTitle, timeSpent, scenarios, contradicted, proposed, waiting]) {
      assert.ok(summary.includes(text), `missing ${text} in ${JSON.stringify(summary)}`)
    }
  },
)

Then('the full plan and step details stay hidden', function (this: SummaryWorld): void {
  assert.throws(() => this.panel.propsOf('plan-steps-row'))
  assert.throws(() => this.panel.propsOf('step-detail'))
  assert.equal(this.texts.includes('Architecture'), false, JSON.stringify(this.texts))
  assert.equal(this.texts.includes('Upcoming'), false, JSON.stringify(this.texts))
  assert.equal(this.texts.includes('To decide'), true, JSON.stringify(this.texts))
  assert.equal(this.texts.includes('Question 1'), false, JSON.stringify(this.texts))
})

Given(
  'a compact readable plan with no current step, scenario fact, contradicted claim, proposed step or pending request',
  function (this: SummaryWorld): void {
    const steps = ['Discover', 'Build'].map((title, index) => ({
      id: `s${index + 1}`,
      title,
      role: 'dev-a',
      status: 'todo',
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    }))
    const snapshot = buildSnapshot({ plan: JSON.stringify({ issue: '#142', title: 'Magic link', steps }) }, NOW)
    this.compact = true
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  },
)

Then(
  'the summary shows no step position or unavailable evidence count and says {string}',
  function (this: SummaryWorld, waiting: string): void {
    const summary = this.panel.textsIn('mobile-summary')
    assert.deepEqual(summary, ['#142', 'Magic link', waiting], JSON.stringify(summary))
  },
)

Given(
  'a compact snapshot with oldest request {string} before {string}, {int} omitted request and a two-option request',
  function (this: SummaryWorld, oldest: string, newer: string, omitted: number): void {
    const textOf = (index: number): string => {
      if (index === 0) return oldest
      if (index === 1) return newer
      return `Request ${index + 1}`
    }
    const requests = Array.from({ length: MAX_QUEUED_REQUESTS + omitted }, (_, index) =>
      JSON.stringify({
        id: `r-${index + 1}`,
        at: new Date(Date.parse('2026-12-01T10:00:00.000Z') + index * 60_000).toISOString(),
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: textOf(index),
        ...(index === 2 ? { options: ['Yes', 'No'] } : {}),
        blocking: false,
      }),
    ).join('\n')
    const snapshot = buildSnapshot(
      {
        plan: JSON.stringify({
          issue: '#142',
          title: 'Magic link',
          steps: [
            {
              id: 's1',
              title: 'Implementation',
              role: 'dev-a',
              status: 'in_progress',
              origin: 'planned',
              startedAt: STARTED_AT,
              endedAt: null,
            },
          ],
        }),
        requests,
      },
      NOW,
    )
    assert.equal(snapshot.omittedRequests, omitted)
    assert.deepEqual(snapshot.queue.slice(0, 2).map(({ text }) => text), [oldest, newer])
    this.compact = true
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
  },
)

Then(
  'To decide keeps {string} before {string}, ends with {string} and keeps option selection followed by Send',
  async function (this: SummaryWorld, oldest: string, newer: string, overflow: string): Promise<void> {
    const section = this.panel.textsIn('to-decide')
    const oldestAt = section.indexOf(`Request: ${oldest}`)
    const newerAt = section.indexOf(`Request: ${newer}`)
    assert.ok(oldestAt >= 0 && newerAt >= 0, JSON.stringify(section))
    assert.ok(oldestAt < newerAt, JSON.stringify(section))
    assert.equal(section.at(-1), overflow, JSON.stringify(section))
    const firstOptionAt = section.indexOf('Yes')
    const secondOptionAt = section.indexOf('No')
    const sendAt = section.indexOf('Send', firstOptionAt)
    assert.ok(
      firstOptionAt >= 0 && secondOptionAt === firstOptionAt + 1 && sendAt === secondOptionAt + 1,
      JSON.stringify(section),
    )
    await this.panel.press('Yes')
    await this.panel.pressId('send-r-3')
    assert.deepEqual(this.answers, [{ workspaceId: 'w1', requestId: 'r-3', answer: 'Yes' }])
  },
)

Given('a compact summary with {int} plan steps', function (this: SummaryWorld, count: number): void {
  const titles = ['Design', 'Implement'].slice(0, count)
  const steps = titles.map((title, index) => ({
    id: `s${index + 1}`,
    title,
    role: 'dev-a',
    status: 'todo',
    origin: 'planned',
    startedAt: null,
    endedAt: null,
  }))
  const snapshot = buildSnapshot(
    { plan: JSON.stringify({ issue: '#396', title: 'Reveal full plan', steps }) },
    NOW,
  )
  this.summaryStepTitles = titles
  this.compact = true
  this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
})

When('the operator chooses {string}', async function (this: SummaryWorld, choice: string): Promise<void> {
  const panel = await openedPanel(this)
  if (panel.texts().includes(choice)) await panel.press(choice)
  this.texts = panel.texts()
})

// press throws on a missing button, so neither view switch can be skipped unnoticed.
When(
  'the operator presses {string} and then {string}',
  async function (this: SummaryWorld, open: string, back: string): Promise<void> {
    await this.panel.press(open)
    assert.throws(() => this.panel.propsOf('mobile-summary'))
    await this.panel.press(back)
    this.panel.propsOf('mobile-summary')
  },
)

Then(
  'the full plan shows both steps in plan order with their existing decision-detail buttons',
  function (this: SummaryWorld): void {
    const titles = this.summaryStepTitles ?? []
    const row = this.panel.textsIn('plan-steps-row')
    assert.deepEqual(
      row.filter((text) => titles.includes(text)),
      titles,
      JSON.stringify(row),
    )
    for (const title of titles) {
      assert.equal(this.panel.pressablePropsOf(title).accessibilityRole, 'button', title)
    }
  },
)
