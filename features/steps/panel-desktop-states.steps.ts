import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { decisionOf, selectStep, stepOf, writeDecisions, writePlan } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'

type PanelStatesWorld = PanelWorld & { stepRows?: readonly string[] }

const decisionTitle = 'Use SQLite'
const decisionRole = 'Role: dev-a · Confidence: high'

// Each poll state as the daemon gives it: no reply yet, a refusal, or a failed call.
const pollReplies: Record<string, Handler> = {
  loading: () => new Promise(() => {}),
  refused: async () => ({ kind: 'refused', reason: 'unknown-worktree' }),
  unreachable: async () => Promise.reject(new Error('the server did not answer')),
}

Given('the poll is {word} and the layout is wide', function (this: PanelStatesWorld, state: string): void {
  const reply = pollReplies[state]
  assert.ok(reply, `unknown poll state: ${state}`)
  this.daemon = { [getSnapshotRpc.name]: reply }
  this.compact = false
})

Given(
  'a plan with {int} steps and the layout is compact',
  function (this: PanelStatesWorld, count: number): void {
    const titles = Array.from({ length: count }, (_, at) => `Step ${at + 1}`)
    writePlan(this, {
      issue: '#338',
      title: 'Read the plan on a desktop',
      steps: titles.map((title, at) => stepOf(`s${at + 1}`, title)),
    })
    // The first step is the one the operator selects; it carries the detail.
    writeDecisions(this, [decisionOf('s1', decisionTitle)])
    this.stepRows = titles.map((title) => `${title} (todo)`)
    this.compact = true
  },
)

Then('a selected step opens its detail directly under it', async function (this: PanelStatesWorld): Promise<void> {
  const [first = '', second = ''] = this.stepRows ?? []
  await selectStep(this, first)
  const rowAt = this.texts.indexOf(first)
  const decisionAt = this.texts.indexOf(decisionTitle)
  const detailEndAt = this.texts.indexOf(decisionRole)
  const nextAt = this.texts.indexOf(this.stepRows?.[1] ?? '')
  assert.ok(second.length > 0 && rowAt >= 0 && decisionAt > rowAt, JSON.stringify(this.texts))
  assert.equal(
    this.texts.slice(rowAt + 1, decisionAt).some((text) => text.endsWith('(todo)')),
    false,
    JSON.stringify(this.texts),
  )
  assert.ok(detailEndAt > decisionAt && nextAt > detailEndAt, JSON.stringify(this.texts))
})
