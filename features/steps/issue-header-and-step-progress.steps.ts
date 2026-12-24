import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then } from '@cucumber/cucumber'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot } from '@agent-flow/core/snapshot'
import { createGetSnapshot, createGitBranchRunner } from '@agent-flow/daemon/snapshot'
import type { AgentSource, ExecFile, GitBranchSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { stepOf, writePlan } from '../support/panel-host'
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

type BranchWorld = PanelWorld & { testHome?: string }

const displayedIssue = '#142'
const displayedTitle = 'Magic link'
const headerPrefix = `${displayedIssue} · worktree `

After({ tags: '@feature:issue-header-and-step-progress' }, function (this: BranchWorld): void {
  if (this.testHome !== undefined) rmSync(this.testHome, { recursive: true, force: true })
})

const useWorktree = (world: BranchWorld, branch: GitBranchSource): void => {
  writePlan(world, { issue: displayedIssue, title: displayedTitle, steps: [stepOf('s1', 'Design')] })
  const home = mkdtempSync(join(tmpdir(), 'issue-header-home-'))
  world.testHome = home
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date('2026-12-01T12:00:00.000Z'),
    ciStatus: async () => ({ noPullRequest: true as const }),
    home,
    gitBranch: branch,
  })
  world.daemon = {
    [getSnapshotRpc.name]: (input, { paseo }) =>
      getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource),
  }
}

Given(
  'the displayed issue {string} runs in a worktree on branch {string} and the layout is {word}',
  function (this: BranchWorld, _displayed: string, branch: string, layout: string): void {
    this.compact = layout === 'compact'
    useWorktree(this, async () => branch)
  },
)

type BranchOutcome = { readonly error: (Error & { code?: unknown }) | null; readonly stdout: string }

const execOf = (outcome: BranchOutcome): ExecFile => (_file, _args, _options, callback) => {
  callback(outcome.error, outcome.stdout)
  return undefined
}

const failureOf = (code: unknown): Error & { code?: unknown } => Object.assign(new Error('git failed'), { code })

const branchSourceOf = (branchRead: string): GitBranchSource => {
  if (branchRead === 'the checkout is detached') {
    return createGitBranchRunner(execOf({ error: failureOf(1), stdout: '' }), '/usr/bin/git')
  }
  if (branchRead === 'git is not installed') return createGitBranchRunner(execOf({ error: null, stdout: '' }), null)
  return createGitBranchRunner(execOf({ error: failureOf('ETIMEDOUT'), stdout: '' }), '/usr/bin/git')
}

Given(
  /^the displayed issue "#142" runs in a worktree where (the checkout is detached|git is not installed|git fails to answer)$/,
  function (this: BranchWorld, branchRead: string): void {
    useWorktree(this, branchSourceOf(branchRead))
  },
)

const hostileBranch = `${'x'.repeat(300)}\u0007\u202e\u001b`

Given(
  'the displayed issue runs in a worktree whose branch name has control characters and 300 code points',
  function (this: BranchWorld): void {
    useWorktree(this, async () => hostileBranch)
  },
)

const headerText = (world: BranchWorld): string => {
  const header = world.texts.find((text) => text.startsWith(displayedIssue))
  assert.ok(header !== undefined, JSON.stringify(world.texts))
  return header
}

Then('the header shows {string}', function (this: BranchWorld, expected: string): void {
  assert.equal(headerText(this), expected, JSON.stringify(this.texts))
})

Then(
  'the header shows {string} with no worktree text and no error',
  function (this: BranchWorld, expected: string): void {
    assert.equal(headerText(this), expected, JSON.stringify(this.texts))
    assert.equal(this.texts.some((text) => text.includes('worktree')), false, JSON.stringify(this.texts))
    assert.equal(this.texts.includes('Snapshot errors'), false, JSON.stringify(this.texts))
    assert.deepEqual(this.panel.textsIn('snapshot-errors'), [], JSON.stringify(this.texts))
  },
)

Then(
  'the header shows the branch with control characters stripped and bounded to 200 code points',
  function (this: BranchWorld): void {
    const header = headerText(this)
    assert.ok(header.startsWith(headerPrefix), JSON.stringify(header))
    const branch = header.slice(headerPrefix.length)
    assert.equal(Array.from(branch).length, 200, JSON.stringify(branch))
    for (const unsafe of ['\u0007', '\u202e', '\u001b']) {
      assert.equal(header.includes(unsafe), false, JSON.stringify(header))
    }
    assert.equal(branch, `${'x'.repeat(199)}\u2026`)
  },
)

Then('the issue and title are still readable', function (this: BranchWorld): void {
  assert.equal(headerText(this).startsWith(displayedIssue), true, JSON.stringify(this.texts))
  assert.ok(this.texts.includes(displayedTitle), JSON.stringify(this.texts))
})
