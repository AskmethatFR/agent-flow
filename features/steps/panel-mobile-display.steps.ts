import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { Given, Then, When } from '@cucumber/cucumber'
import { act } from 'react'
import { getRunningAgentsRpc, selectAgentRpc } from '../../panel/shared/agent-selection-rpc'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { decisionOf, openPanel, selectStep, stepOf, writeDecisions, writePlan } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'

type PanelMobileWorld = PanelWorld & {
  width?: number
  stepRows?: readonly string[]
  requestTexts?: readonly string[]
  polls?: number
}

// A step row is found and pressed by its title; its status is a text of its own.
const rowOf = (title: string): string => title

const agentChoice = { workspaceId: 'w7', label: 'Running agent · w7', state: 'running' as const }

const decisionTitle = 'Use SQLite'
const decisionEnd = 'Confidence: high'
const nextStep = 'Write the store'
const openPlanLabel = 'Open plan and decisions'

const openFullPlan = async (world: PanelMobileWorld): Promise<void> => {
  if (!world.panel.texts().includes(openPlanLabel)) return
  await world.panel.press(openPlanLabel)
  world.texts = world.panel.texts()
}

Given(
  'a plan with {int} steps and a screen {int} px wide',
  function (this: PanelMobileWorld, count: number, width: number): void {
    const titles = Array.from({ length: count }, (_, at) => `Step ${at + 1}`)
    writePlan(this, {
      issue: '#300',
      title: 'Read the plan on a phone',
      steps: titles.map((title, at) => stepOf(`s${at + 1}`, title)),
    })
    this.stepRows = titles.map(rowOf)
    this.width = width
    // A phone-wide screen is the host's compact layout.
    this.compact = true
  },
)

Given('a step with one decision and a step after it', function (this: PanelMobileWorld): void {
  this.expectedStep = 'Pick the store'
  writePlan(this, {
    issue: '#300',
    title: 'Read the plan on a phone',
    steps: [stepOf('s1', this.expectedStep), stepOf('s2', nextStep)],
  })
  writeDecisions(this, [decisionOf('s1', decisionTitle)])
  this.compact = true
})

Given('a plan with a step and a running agent to choose', function (this: PanelMobileWorld): void {
  this.expectedStep = 'Pick the store'
  writePlan(this, { issue: '#300', title: 'Read the plan on a phone', steps: [stepOf('s1', this.expectedStep)] })
  this.daemon = {
    [getRunningAgentsRpc.name]: async () => ({ kind: 'running-agents', choices: [agentChoice] }),
    [selectAgentRpc.name]: async () => ({ kind: 'selected', selection: agentChoice }),
  }
  this.compact = true
})

Given('a plan with two steps, one open', function (this: PanelMobileWorld): void {
  this.expectedStep = 'Pick the store'
  writePlan(this, {
    issue: '#300',
    title: 'Read the plan on a phone',
    steps: [stepOf('s1', this.expectedStep), stepOf('s2', nextStep)],
  })
  // A decision naming no step of the plan puts an error in the snapshot, so its section title shows.
  writeDecisions(this, [decisionOf('s9', decisionTitle)])
  this.compact = true
})

Given(
  'one snapshot with a Blocking request, a Detected item and a current step',
  function (this: PanelMobileWorld): void {
    const queued = (id: string, text: string, blocking: boolean, origin: string) => ({
      id,
      step: 's1',
      role: 'dev-a',
      type: 'question',
      text,
      options: [],
      blocking,
      waitingTime: null,
      origin,
    })
    const snapshot = {
      issue: '#300',
      title: 'Read the plan on a phone',
      steps: [
        {
          id: 's1',
          title: 'Pick the store',
          role: 'dev-a',
          status: 'in_progress',
          origin: 'planned',
          timeSpent: { milliseconds: 0, label: '0 min' },
          decisions: [],
          omittedDecisions: 0,
          facts: [],
          omittedFacts: 0,
          ranTool: false,
        },
      ],
      currentStepId: 's1',
      currentAgent: null,
      ci: null,
      unattachedFacts: [],
      omittedUnattachedFacts: 0,
      queue: [queued('r-1', 'Which table?', true, 'request'), queued('d-1', 'Refactor the logger', false, 'detected')],
      omittedRequests: 0,
      requestsUnreadable: false,
      errors: [],
    }
    this.polls = 0
    this.daemon = {
      [getSnapshotRpc.name]: async () => {
        this.polls = (this.polls ?? 0) + 1
        return { kind: 'snapshot', snapshot }
      },
    }
  },
)

// The strip lists active issues from the discovery reply; the open workspace has no plan of its own here.
Given(
  /^(denied enumeration, one readable|20 issues and 1 omitted)$/,
  function (this: PanelMobileWorld, discovery: string): void {
    const snapshotOf = (issue: string | null) => ({
      issue,
      title: null,
      steps: [],
      currentStepId: null,
      currentAgent: null,
      ci: null,
      unattachedFacts: [],
      omittedUnattachedFacts: 0,
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: false,
      errors: [],
    })
    const entryOf = (index: number) => ({
      workspaceId: `w${index}`,
      snapshot: snapshotOf(`#${index}`),
      attention: 'progressing',
    })
    const denied = discovery === 'denied enumeration, one readable'
    const reply = {
      kind: 'active-issues',
      scope: denied ? 'current-workspace-only' : 'current-project',
      entries: denied ? [entryOf(42)] : Array.from({ length: 20 }, (_, at) => entryOf(at + 1)),
      omittedActiveIssues: denied ? 0 : 1,
      attentionRefresh: 'poll',
    }
    this.daemon = {
      [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: snapshotOf(null) }),
      [getActiveIssuesRpc.name]: async () => reply,
    }
    this.compact = true
  },
)

Given('the layout is {word}', function (this: PanelMobileWorld, layout: string): void {
  this.compact = layout === 'compact'
})

Then(
  'the copy, the order, the Blocking, Detected and Current markers and the 2 s poll are the desktop ones',
  async function (this: PanelMobileWorld): Promise<void> {
    const desktop = ['To decide', 'Blocking', 'Request: Which table?', 'Detected: Refactor the logger', 'Current']
    const at = desktop.map((text) => this.texts.indexOf(text))
    assert.deepEqual(at, [...at].sort((a, b) => a - b), JSON.stringify(this.texts))
    assert.ok(!at.includes(-1), JSON.stringify(this.texts))
    assert.equal(this.polls, 1)
    await act(async () => {
      mock.timers.tick(2_000)
    })
    assert.equal(this.polls, 2)
  },
)

When('the operator taps the step', async function (this: PanelMobileWorld): Promise<void> {
  await openPanel(this)
  await openFullPlan(this)
  await selectStep(this, rowOf(this.expectedStep))
})

When(
  'the operator opens the Agent Flow panel and opens the full plan',
  async function (this: PanelMobileWorld): Promise<void> {
    await openPanel(this)
    await openFullPlan(this)
  },
)

Then(
  'the {int} steps appear one under the other in plan order',
  function (this: PanelMobileWorld, count: number): void {
    const expected = this.stepRows ?? []
    assert.equal(expected.length, count)
    assert.deepEqual(
      this.texts.filter((text) => expected.includes(text)),
      expected,
      JSON.stringify(this.texts),
    )
    const sideBySide = this.panel
      .hostStyles()
      .filter(({ style }) => String(style.flexDirection ?? 'column').startsWith('row'))
    assert.deepEqual(sideBySide, [])
  },
)

Then('the panel has no horizontal scroll', function (this: PanelMobileWorld): void {
  const width = this.width ?? 0
  const nodes = this.panel.hostStyles()
  assert.deepEqual(
    nodes.filter(({ horizontal }) => horizontal === true),
    [],
  )
  const wider = nodes.filter(({ style }) =>
    [style.width, style.minWidth].some((size) => typeof size === 'number' && size > width),
  )
  assert.deepEqual(wider, [])
})

Then('its decision shows directly under that step', function (this: PanelMobileWorld): void {
  const rowAt = this.texts.indexOf(rowOf(this.expectedStep))
  const decisionAt = this.texts.indexOf(decisionTitle)
  assert.ok(rowAt >= 0 && decisionAt > rowAt, JSON.stringify(this.texts))
  assert.equal(
    this.texts.slice(rowAt + 1, decisionAt).some((text) => [this.expectedStep, nextStep].includes(text)),
    false,
    JSON.stringify(this.texts),
  )
})

Then('the next step is below the detail', function (this: PanelMobileWorld): void {
  const detailEndAt = this.texts.indexOf(decisionEnd)
  const nextAt = this.texts.indexOf(rowOf(nextStep))
  assert.ok(detailEndAt > this.texts.indexOf(decisionTitle), JSON.stringify(this.texts))
  assert.ok(nextAt > detailEndAt, JSON.stringify(this.texts))
})

Then(
  'each step row is a button, expanded for the open one and collapsed for the other',
  async function (this: PanelMobileWorld): Promise<void> {
    // The open step is the one the operator tapped.
    await selectStep(this, rowOf(this.expectedStep))
    const announced = [this.expectedStep, nextStep].map((title) => {
      const { accessibilityRole, accessibilityState } = this.panel.pressablePropsOf(rowOf(title))
      return { accessibilityRole, accessibilityState }
    })
    assert.deepEqual(announced, [
      { accessibilityRole: 'button', accessibilityState: { expanded: true } },
      { accessibilityRole: 'button', accessibilityState: { expanded: false } },
    ])
  },
)

Then('{string} and {string} are headers', function (this: PanelMobileWorld, first: string, second: string): void {
  assert.deepEqual(
    [first, second].map((title) => this.panel.textPropsOf(title).accessibilityRole),
    ['header', 'header'],
  )
})

// The queue's texts in the snapshot's order: not alphabetical, so a re-sort by the panel would show.
const queueTexts = ['Pick the cache', 'Which table?', 'Name the index'] as const

Given(
  'a queue of {int} rows in snapshot order, the oldest last in the file, and {int} request omitted',
  function (this: PanelMobileWorld, count: number, omitted: number): void {
    const texts = queueTexts.slice(0, count)
    this.requestTexts = texts
    this.daemon = {
      [getSnapshotRpc.name]: async () => ({
        kind: 'snapshot',
        snapshot: {
          issue: '#300',
          title: 'Read the plan on a phone',
          steps: [],
          currentStepId: null,
          currentAgent: null,
          ci: null,
          unattachedFacts: [],
          omittedUnattachedFacts: 0,
          queue: texts.map((text, at) => ({
            id: `r-${at + 1}`,
            step: null,
            role: 'dev-a',
            type: 'question',
            text,
            options: [],
            blocking: false,
            waitingTime: null,
            origin: 'request',
          })),
          omittedRequests: omitted,
          requestsUnreadable: false,
          errors: [],
        },
      }),
    }
  },
)

Then('the To decide rows are in the snapshot order, with no re-sorting', function (this: PanelMobileWorld): void {
  const rows = (this.requestTexts ?? []).map((text) => `Request: ${text}`)
  const at = rows.map((row) => this.texts.indexOf(row))
  assert.ok(rows.length > 0 && !at.includes(-1), JSON.stringify(this.texts))
  assert.deepEqual(at, [...at].sort((a, b) => a - b), JSON.stringify(this.texts))
})

Then('{string} ends the section', function (this: PanelMobileWorld, text: string): void {
  const texts = this.requestTexts ?? []
  const lastRowAt = this.texts.indexOf(`Request: ${texts[texts.length - 1]}`)
  const endAt = this.texts.indexOf(text)
  assert.ok(lastRowAt >= 0 && endAt > lastRowAt, JSON.stringify(this.texts))
  assert.equal(
    this.texts.slice(endAt + 1).some((line) => line.startsWith('Request: ')),
    false,
    JSON.stringify(this.texts),
  )
})

// Each poll state as the daemon gives it: no reply yet, a refusal, or a failed call.
const pollReplies: Record<string, Handler> = {
  loading: () => new Promise(() => {}),
  refused: async () => ({ kind: 'refused', reason: 'unknown-worktree' }),
  unreachable: async () => Promise.reject(new Error('the server did not answer')),
}

Given('the poll is {word}', function (this: PanelMobileWorld, state: string): void {
  const reply = pollReplies[state]
  assert.ok(reply, `unknown poll state: ${state}`)
  this.daemon = { [getSnapshotRpc.name]: reply }
  this.compact = true
})

Then('the panel shows {string}', function (this: PanelMobileWorld, copy: string): void {
  assert.ok(this.texts.includes(copy), JSON.stringify(this.texts))
})

const unreachableNotice = 'The Agent Flow server did not answer. Retrying.'

Given(
  'the last poll failed and the panel shows the unreachable notice',
  async function (this: PanelMobileWorld): Promise<void> {
    this.expectedStep = 'Pick the store'
    writePlan(this, { issue: '#300', title: 'Read the plan on a phone', steps: [stepOf('s1', this.expectedStep)] })
    this.snapshotUnreachable = true
    this.compact = true
    await openPanel(this)
    assert.ok(this.texts.includes(unreachableNotice), JSON.stringify(this.texts))
  },
)

When('the next poll succeeds', async function (this: PanelMobileWorld): Promise<void> {
  this.snapshotUnreachable = false
  await act(async () => {
    mock.timers.tick(2_000)
  })
  this.texts = this.panel.texts()
})

Then('the panel shows the plan again', async function (this: PanelMobileWorld): Promise<void> {
  await openFullPlan(this)
  assert.ok(this.texts.includes(rowOf(this.expectedStep)), JSON.stringify(this.texts))
  assert.equal(this.texts.includes(unreachableNotice), false, JSON.stringify(this.texts))
})

const controls = [String.fromCodePoint(0x202e), String.fromCodePoint(0x07)]
const hostileOf = (letter: string, over: number): string => `${letter.repeat(over + 100)}${controls.join('')}`
const codePoints = (text: string | undefined): number => Array.from(text ?? '').length

// The three texts as the panel shows them: the issue title, the step title (before its status) and the error line.
const hostileTexts = (texts: readonly string[]): (string | undefined)[] => [
  texts.find((text) => text.startsWith('x')),
  texts.find((text) => text.startsWith('y')),
  texts.find((text) => text.startsWith('plan.json')),
]

Given(
  'an issue title, a step title and an error text with control characters and over {int} code points',
  function (this: PanelMobileWorld, over: number): void {
    const snapshot = {
      issue: '#300',
      title: hostileOf('x', over),
      steps: [
        {
          id: 's1',
          title: hostileOf('y', over),
          role: 'dev-a',
          status: 'todo',
          origin: 'planned',
          timeSpent: { milliseconds: 0, label: '0 min' },
          decisions: [],
          omittedDecisions: 0,
          facts: [],
          omittedFacts: 0,
          ranTool: false,
        },
      ],
      currentStepId: null,
      currentAgent: null,
      ci: null,
      unattachedFacts: [],
      omittedUnattachedFacts: 0,
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: false,
      errors: [{ file: 'plan.json', location: null, field: null, message: hostileOf('z', over) }],
    }
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
    this.width = 360
    this.compact = true
  },
)

Then(
  'the control characters are gone and each text is cut to {int} code points',
  function (this: PanelMobileWorld, bound: number): void {
    assert.deepEqual(hostileTexts(this.texts).map(codePoints), [bound, bound, bound], JSON.stringify(this.texts))
    assert.equal(
      this.texts.some((text) => controls.some((control) => text.includes(control))),
      false,
      JSON.stringify(this.texts),
    )
  },
)

Then('the texts wrap inside the screen width', function (this: PanelMobileWorld): void {
  const width = this.width ?? 0
  const shown = this.texts.filter((text) => /^(x|y|plan\.json)/.test(text))
  assert.equal(shown.length, 3, JSON.stringify(this.texts))
  // A Text wraps unless it is held to a line count or a width wider than the screen.
  const held = shown
    .map((text) => this.panel.textPropsOf(text))
    .filter(({ numberOfLines, style }) => {
      const { width: fixed } = (style ?? {}) as { width?: unknown }
      return numberOfLines !== undefined || (typeof fixed === 'number' && fixed > width)
    })
  assert.deepEqual(held, [])
  assert.deepEqual(
    this.panel.hostStyles().filter(({ horizontal }) => horizontal === true),
    [],
  )
})

// r-3 is the two-option request of the compact snapshot (panel-mobile-summary.steps.ts).
Then(
  'each option, the answer field and Send have a hit area of at least {int} px',
  function (this: PanelMobileWorld, least: number): void {
    const styles = [
      ...['Yes', 'No', 'Send'].map((label) => this.panel.pressableStyleOf(label)),
      this.panel.propsOf('answer-r-3').style as Record<string, unknown>,
    ]
    for (const style of styles) {
      assert.ok(typeof style.minHeight === 'number' && style.minHeight >= least, JSON.stringify(style))
    }
  },
)

const rowContent: Record<string, string> = {
  'step row': rowOf('Pick the store'),
  'agent choice': agentChoice.label,
  'clear selection': 'Clear selection',
}

Then(
  /^the (step row|agent choice|clear selection) has a hit area of at least (\d+) px$/,
  async function (this: PanelMobileWorld, row: string, least: string): Promise<void> {
    // Clear selection shows only once an agent is chosen.
    if (row === 'clear selection') await this.panel.press(agentChoice.label)
    const style = this.panel.pressableStyleOf(rowContent[row] ?? row)
    assert.ok(typeof style.minHeight === 'number' && style.minHeight >= Number(least), JSON.stringify(style))
  },
)
