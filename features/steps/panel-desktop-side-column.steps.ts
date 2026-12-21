import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import type { PanelWorld } from '../support/panel-host.ts'

// requestTexts is read by the shared '{string} ends the section' step (panel-mobile-display.steps.ts).
type SideColumnWorld = PanelWorld & { requestTexts?: readonly string[] }

// Not alphabetical, so a re-sort by the panel would show.
const queueTexts = ['Pick the cache', 'Which table?', 'Name the index'] as const

Given(
  'a queue of {int} requests in snapshot order and {int} omitted, and the layout is wide',
  function (this: SideColumnWorld, count: number, omitted: number): void {
    const texts = queueTexts.slice(0, count)
    const snapshot = {
      issue: '#338',
      title: 'Read the plan on a desktop',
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
    }
    this.requestTexts = texts
    this.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
    this.compact = false
  },
)

Then(
  'the To decide rows show in the side column in the snapshot order, with no re-sorting',
  function (this: SideColumnWorld): void {
    const rows = (this.requestTexts ?? []).map((text) => `Request: ${text}`)
    const column = this.panel.textsIn('to-decide')
    assert.ok(rows.length > 0, JSON.stringify(this.texts))
    assert.deepEqual(
      column.filter((text) => text.startsWith('Request: ')),
      rows,
      JSON.stringify(column),
    )
    const direction = this.panel.propsOf('panel-columns').style as { flexDirection?: string }
    assert.ok(String(direction.flexDirection).startsWith('row'), JSON.stringify(direction))
  },
)

const cardOf = (at: number): string[] => [`#${at}`, `Issue ${at}`, 'Progressing']

Given('{int} active issues and the layout is wide', function (this: SideColumnWorld, count: number): void {
  const snapshotOf = (issue: string | null, title: string | null) => ({
    issue,
    title,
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
  const entries = Array.from({ length: count }, (_, index) => ({
    workspaceId: `w${index + 1}`,
    snapshot: snapshotOf(`#${index + 1}`, `Issue ${index + 1}`),
    attention: 'progressing',
  }))
  this.daemon = {
    [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: snapshotOf(null, null) }),
    [getActiveIssuesRpc.name]: async () => ({
      kind: 'active-issues',
      scope: 'current-project',
      entries,
      omittedActiveIssues: 0,
      attentionRefresh: 'poll',
    }),
  }
  this.compact = false
})

Then(
  'the strip shows {int} cards in a row, each with its issue, title and attention label',
  function (this: SideColumnWorld, count: number): void {
    const cards = Array.from({ length: count }, (_, index) => cardOf(index + 1))
    assert.deepEqual(this.panel.textsIn('active-issues'), cards.flat(), JSON.stringify(this.texts))
    const row = this.panel.propsOf('active-issues').style as { flexDirection?: string }
    assert.equal(row.flexDirection, 'row', JSON.stringify(row))
  },
)
