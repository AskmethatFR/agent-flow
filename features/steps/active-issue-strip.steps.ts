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

When('the operator opens the Agent Flow panel', async function (this: PanelWorld): Promise<void> {
  await openPanel(this)
})

Then(/^the strip shows (.+)$/, function (this: PanelWorld, scopeEvidence: string): void {
  const texts = this.texts
  if (scopeEvidence === 'only that issue, labelled "Current workspace only"') {
    const scopeAt = texts.indexOf('Current workspace only')
    const issueAt = texts.indexOf('#42')
    assert.ok(scopeAt >= 0 && issueAt > scopeAt, JSON.stringify(texts))
    assert.deepEqual(texts.filter((text) => text.startsWith('#')), ['#42'])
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
  if (scopeEvidence === '"No active issues." and no partial-scope label') {
    assert.ok(texts.includes('No active issues.'), JSON.stringify(texts))
    assert.equal(texts.includes('Current workspace only'), false, JSON.stringify(texts))
    return
  }
  assert.fail(`unknown scope evidence: ${scopeEvidence}`)
})
