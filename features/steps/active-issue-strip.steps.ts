import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { openPanel } from '../support/panel-host'
import type { PanelWorld } from '../support/panel-host'

type Scope = 'current-project' | 'current-workspace-only'

const snapshot = (issue: string | null, title: string | null) => ({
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

const activeReply = (scope: Scope, entries: unknown[], omittedActiveIssues = 0) => ({
  kind: 'active-issues',
  scope,
  entries,
  omittedActiveIssues,
  attentionRefresh: 'poll',
})

const entry = (index: number) => ({
  workspaceId: `w${index}`,
  snapshot: snapshot(`#${index}`, `Issue ${index}`),
  attention: 'progressing',
})

const useReplies = (world: PanelWorld, reply: unknown): void => {
  world.daemon = {
    [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: snapshot(null, null) }),
    [getActiveIssuesRpc.name]: async () => reply,
  }
}

Given(
  /^(denied enumeration with readable current workspace snapshot|denied enumeration with no readable current workspace snapshot|twenty returned active issues and one omitted active issue|successful enumeration with no active issue)$/,
  function (this: PanelWorld, discoveryResult: string): void {
    if (discoveryResult === 'denied enumeration with readable current workspace snapshot') {
      useReplies(
        this,
        activeReply('current-workspace-only', [{ ...entry(42), label: 'Current workspace only' }]),
      )
      return
    }
    if (discoveryResult === 'denied enumeration with no readable current workspace snapshot') {
      useReplies(this, activeReply('current-workspace-only', []))
      return
    }
    if (discoveryResult === 'twenty returned active issues and one omitted active issue') {
      useReplies(
        this,
        activeReply('current-project', Array.from({ length: 20 }, (_, index) => entry(index + 1)), 1),
      )
      return
    }
    useReplies(this, activeReply('current-project', []))
  },
)

Given(
  /^(an issue snapshot with a plan\.json error|discovery refused for an unknown current workspace|discovery transport rejecting with secret detail|hostile issue title and error text)$/,
  function (this: PanelWorld, failure: string): void {
    if (failure === 'discovery refused for an unknown current workspace') {
      useReplies(this, { kind: 'refused', reason: 'unknown-worktree' })
      return
    }
    if (failure === 'discovery transport rejecting with secret detail') {
      this.daemon = {
        [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot: snapshot(null, null) }),
        [getActiveIssuesRpc.name]: async () => Promise.reject(new Error('secret transport detail')),
      }
      return
    }
    if (failure === 'an issue snapshot with a plan.json error') {
      const current = entry(42)
      useReplies(
        this,
        activeReply('current-project', [
          {
            ...current,
            snapshot: {
              ...current.snapshot,
              errors: [{ file: 'plan.json', location: null, field: null, message: 'malformed' }],
            },
          },
        ]),
      )
      return
    }
    const hostile = `${String.fromCodePoint(0x202e)}evil${String.fromCodePoint(0x07)}`
    const long = 'x'.repeat(300)
    const current = entry(42)
    useReplies(
      this,
      activeReply('current-project', [
        {
          ...current,
          snapshot: {
            ...current.snapshot,
            issue: `#${hostile}`,
            title: `${long}${hostile}`,
            errors: [{ file: `f${hostile}`, location: null, field: null, message: `${long}${hostile}` }],
          },
        },
      ]),
    )
  },
)

When('the operator opens the Agent Flow panel', async function (this: PanelWorld): Promise<void> {
  await openPanel(this)
})

// The desktop cards row has its own step (panel-desktop-side-column.steps.ts).
Then(/^the strip shows (?!\d+ cards in a row)(.+)$/, function (this: PanelWorld, scopeEvidence: string): void {
  const texts = this.texts
  if (scopeEvidence === 'only that issue, labelled "Current workspace only"') {
    const scopeAt = texts.indexOf('Current workspace only')
    const issueAt = texts.indexOf('#42')
    assert.ok(scopeAt >= 0 && issueAt > scopeAt, JSON.stringify(texts))
    assert.deepEqual(texts.filter((text) => text.startsWith('#')), ['#42'])
    return
  }
  if (scopeEvidence === 'one row and "Current workspace only"') {
    const scopeAt = texts.indexOf('Current workspace only')
    assert.ok(scopeAt >= 0, JSON.stringify(texts))
    assert.deepEqual(texts.filter((text) => text.startsWith('#')), ['#42'], JSON.stringify(texts))
    return
  }
  if (scopeEvidence === '"Current workspace only" and no issue row') {
    assert.ok(texts.includes('Current workspace only'), JSON.stringify(texts))
    assert.equal(texts.some((text) => text.startsWith('#')), false, JSON.stringify(texts))
    assert.equal(texts.includes('No active issues.'), false, JSON.stringify(texts))
    return
  }
  if (scopeEvidence === 'all twenty rows and "Active issues not shown: 1"') {
    assert.equal(texts.filter((text) => /^#\d+$/.test(text)).length, 20, JSON.stringify(texts))
    const omittedAt = texts.indexOf('Active issues not shown: 1')
    assert.ok(omittedAt > texts.lastIndexOf('#20'), JSON.stringify(texts))
    return
  }
  if (scopeEvidence === 'twenty rows and "Active issues not shown: 1"') {
    assert.equal(texts.filter((text) => /^#\d+$/.test(text)).length, 20, JSON.stringify(texts))
    assert.ok(texts.indexOf('Active issues not shown: 1') > texts.lastIndexOf('#20'), JSON.stringify(texts))
    return
  }
  if (scopeEvidence === '"No active issues." and no partial-scope label') {
    assert.ok(texts.includes('No active issues.'), JSON.stringify(texts))
    assert.equal(texts.includes('Current workspace only'), false, JSON.stringify(texts))
    return
  }
  assert.fail(`unknown scope evidence: ${scopeEvidence}`)
})

Then(
  /^(the issue stays listed with its "plan\.json · malformed" error row|"Agent Flow cannot read this workspace\."|"Active issues could not be loaded\." and no secret detail|control characters stripped, text bounded to 200 code points, issue and error still readable)$/,
  function (this: PanelWorld, visibleOutcome: string): void {
    const texts = this.texts
    if (visibleOutcome === 'the issue stays listed with its "plan.json · malformed" error row') {
      const issueAt = texts.indexOf('#42')
      const errorAt = texts.indexOf('plan.json · malformed')
      assert.ok(issueAt >= 0 && errorAt > issueAt, JSON.stringify(texts))
      return
    }
    if (visibleOutcome === '"Agent Flow cannot read this workspace."') {
      assert.ok(texts.includes('Agent Flow cannot read this workspace.'), JSON.stringify(texts))
      return
    }
    if (visibleOutcome === '"Active issues could not be loaded." and no secret detail') {
      assert.ok(texts.includes('Active issues could not be loaded.'), JSON.stringify(texts))
      assert.equal(texts.some((text) => text.includes('secret transport detail')), false, JSON.stringify(texts))
      return
    }
    const title = texts.find((text) => text.startsWith('x'))
    const error = texts.find((text) => text.startsWith('fevil'))
    assert.ok(texts.includes('#evil'), JSON.stringify(texts))
    assert.ok(texts.includes('Progressing'), JSON.stringify(texts))
    assert.equal(Array.from(title ?? '').length, 200, JSON.stringify(texts))
    assert.equal(Array.from(error ?? '').length, 200, JSON.stringify(texts))
    assert.ok(error?.includes('fevil'), JSON.stringify(texts))
    assert.equal(
      texts.some((text) => text.includes(String.fromCodePoint(0x202e)) || text.includes(String.fromCodePoint(0x07))),
      false,
      JSON.stringify(texts),
    )
  },
)
