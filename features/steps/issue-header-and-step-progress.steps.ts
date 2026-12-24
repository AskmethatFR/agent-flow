import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot } from '@agent-flow/core/snapshot'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { stepOf } from '../support/panel-host'
import type { PanelWorld } from '../support/panel-host'

const snapshotAt = new Date('2026-12-01T12:00:00.000Z')
const defaultIssue = '#354'
const defaultTitle = 'Issue header and step progress'

type CardOptions = {
  readonly issue?: string
  readonly title?: string
  readonly current: number | null
  readonly allDone?: boolean
  readonly proposed?: boolean
}

const snapshotOf = ({
  issue = defaultIssue,
  title = defaultTitle,
  current,
  allDone = false,
  proposed = false,
}: CardOptions): Snapshot => {
  const steps = Array.from({ length: 6 }, (_, index) => {
    const position = index + 1
    const status = position === current ? 'in_progress' : allDone ? 'done' : 'todo'
    return {
      ...stepOf(`s${position}`, `Step ${position}`, status),
      origin: proposed && position > 4 ? 'proposed' : 'planned',
    }
  })
  return buildSnapshot({ plan: JSON.stringify({ issue, title, steps }) }, snapshotAt)
}

const emptySnapshot = buildSnapshot({ plan: { unavailable: 'missing' } }, snapshotAt)

const useCards = (world: PanelWorld, snapshots: readonly Snapshot[]): void => {
  world.daemon = {
    [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: emptySnapshot }),
    [getActiveIssuesRpc.name]: async () => ({
      kind: 'active-issues',
      scope: 'current-project',
      entries: snapshots.map((snapshot, index) => ({
        workspaceId: `w${index + 1}`,
        snapshot,
        attention: 'progressing',
      })),
      omittedActiveIssues: 0,
      attentionRefresh: 'poll',
    }),
  }
}

const cardRows = (world: PanelWorld, issue: string, title: string): string[] => {
  const texts = world.texts
  const issueAt = texts.indexOf(issue)
  const titleAt = texts.indexOf(title, issueAt + 1)
  const attentionAt = texts.indexOf('Progressing', titleAt + 1)
  assert.ok(issueAt >= 0 && titleAt > issueAt && attentionAt > titleAt, JSON.stringify(texts))
  return texts.slice(issueAt, attentionAt + 1)
}

Given(
  'an active issue whose plan has 6 steps, proposed ones included, and the third is in progress',
  function (this: PanelWorld): void {
    useCards(this, [snapshotOf({ current: 3, proposed: true })])
  },
)

Given('2 active issues, one at step 3 of 6 and one at step 4 of 6', function (this: PanelWorld): void {
  useCards(this, [
    snapshotOf({ issue: '#355', title: 'First active issue', current: 3 }),
    snapshotOf({ issue: '#356', title: 'Second active issue', current: 4 }),
  ])
})

Given(
  /^an active issue whose plan has 6 steps and (no step started|every step done)$/,
  function (this: PanelWorld, progress: string): void {
    useCards(this, [snapshotOf({ current: null, allDone: progress === 'every step done' })])
  },
)

Then(
  'the card of that issue shows {string} with its issue, title and attention label',
  function (this: PanelWorld, position: string): void {
    const rows = cardRows(this, defaultIssue, defaultTitle)
    assert.ok(rows.includes(position), JSON.stringify(rows))
  },
)

Then(
  'the first card shows {string} and the second card shows {string}',
  function (this: PanelWorld, first: string, second: string): void {
    const firstRows = cardRows(this, '#355', 'First active issue')
    const secondRows = cardRows(this, '#356', 'Second active issue')
    assert.ok(firstRows.includes(first) && !firstRows.includes(second), JSON.stringify(firstRows))
    assert.ok(secondRows.includes(second) && !secondRows.includes(first), JSON.stringify(secondRows))
    assert.ok(this.texts.indexOf('#355') < this.texts.indexOf('#356'), JSON.stringify(this.texts))
  },
)

Then(
  'the card shows no {string} text and still shows its issue, title and attention label',
  function (this: PanelWorld, text: string): void {
    const rows = cardRows(this, defaultIssue, defaultTitle)
    assert.equal(rows.some((row) => row.includes(text)), false, JSON.stringify(rows))
  },
)
