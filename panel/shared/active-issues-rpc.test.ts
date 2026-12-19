import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import type { Snapshot } from '@agent-flow/core/snapshot'
import type { ActiveIssuesReply } from '@agent-flow/daemon/active-issues'
import { getActiveIssuesRpc } from './active-issues-rpc'

type SchemaReply = z.output<typeof getActiveIssuesRpc.output>

const snapshot: Snapshot = {
  issue: '#42',
  title: 'Plan',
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
}

const activeReply = {
  kind: 'active-issues' as const,
  scope: 'current-project' as const,
  entries: [{ workspaceId: 'w1', snapshot, attention: 'progressing' }],
  omittedActiveIssues: 0,
  attentionRefresh: 'poll' as const,
}

describe('getActiveIssuesRpc', () => {
  it('is named get-active-issues, the closest name defineRpc accepts to getActiveIssues', () => {
    expect(getActiveIssuesRpc.name).toBe('get-active-issues')
  })

  it('mirrors the daemon reply field for field', () => {
    expectTypeOf<SchemaReply>().toEqualTypeOf<ActiveIssuesReply>()
  })

  it('the_rpc_reply_schema_requires_attention_refresh_on_every_active_issues_reply', () => {
    for (const scope of ['current-project', 'current-workspace-only'] as const) {
      for (const attentionRefresh of ['poll', 'push']) {
        expect(getActiveIssuesRpc.output.safeParse({ ...activeReply, scope, attentionRefresh }).success).toBe(true)
      }
      const { attentionRefresh: _, ...without } = { ...activeReply, scope }
      expect(getActiveIssuesRpc.output.safeParse(without).success).toBe(false)
      expect(getActiveIssuesRpc.output.safeParse({ ...activeReply, scope, attentionRefresh: 'other' }).success).toBe(false)
    }
  })

  it('accepts an active-issues reply and a refusal', () => {
    expect(getActiveIssuesRpc.output.parse(activeReply)).toEqual(activeReply)
    const refused = { kind: 'refused', reason: 'unknown-worktree' }
    expect(getActiveIssuesRpc.output.parse(refused)).toEqual(refused)
  })

  it('accepts the current-workspace fallback label', () => {
    const labelled = {
      ...activeReply,
      entries: [{ workspaceId: 'w1', snapshot, attention: 'progressing', label: 'Current workspace only' }],
    }

    expect(getActiveIssuesRpc.output.safeParse(labelled).success).toBe(true)
  })

  it('requires a current-project or current-workspace-only scope', () => {
    expect(
      getActiveIssuesRpc.output.safeParse({ ...activeReply, scope: 'current-workspace-only' }).success,
    ).toBe(true)
    expect(getActiveIssuesRpc.output.safeParse({ ...activeReply, scope: 'other' }).success).toBe(false)
    const { scope: _, ...withoutScope } = activeReply
    expect(getActiveIssuesRpc.output.safeParse(withoutScope).success).toBe(false)
  })

  it('accepts at most twenty entries', () => {
    const entries = Array.from({ length: 20 }, (_, index) => ({
      workspaceId: `w${index}`,
      snapshot,
      attention: 'progressing',
    }))

    expect(getActiveIssuesRpc.output.safeParse({ ...activeReply, entries }).success).toBe(true)
    expect(
      getActiveIssuesRpc.output.safeParse({
        ...activeReply,
        entries: [...entries, { workspaceId: 'w21', snapshot, attention: 'progressing' }],
      }).success,
    ).toBe(false)
  })

  it('accepts only a bounded entry workspaceId', () => {
    const withWorkspaceId = (workspaceId: string) => ({
      ...activeReply,
      entries: [{ workspaceId, snapshot, attention: 'progressing' }],
    })

    expect(getActiveIssuesRpc.output.safeParse(withWorkspaceId('w1')).success).toBe(true)
    expect(getActiveIssuesRpc.output.safeParse(withWorkspaceId('x'.repeat(257))).success).toBe(false)
  })

  it('rejects an unknown kind, refusal reason or entry field', () => {
    expect(getActiveIssuesRpc.output.safeParse({ kind: 'other' }).success).toBe(false)
    expect(getActiveIssuesRpc.output.safeParse({ kind: 'refused', reason: 'nope' }).success).toBe(false)
    expect(
      getActiveIssuesRpc.output.safeParse({
        kind: 'active-issues',
        entries: [{ workspaceId: 'w1', snapshot, attention: 'progressing', extra: true }],
      }).success,
    ).toBe(false)
    expect(getActiveIssuesRpc.output.safeParse({ kind: 'active-issues', entries: [{ snapshot }] }).success).toBe(false)
  })

  it('requires a non-negative integer omittedActiveIssues count', () => {
    expect(getActiveIssuesRpc.output.safeParse({ ...activeReply, omittedActiveIssues: 1 }).success).toBe(true)
    const { omittedActiveIssues: _, ...withoutCount } = activeReply
    expect(getActiveIssuesRpc.output.safeParse(withoutCount).success).toBe(false)
    for (const omittedActiveIssues of [-1, 1.5]) {
      expect(getActiveIssuesRpc.output.safeParse({ ...activeReply, omittedActiveIssues }).success).toBe(false)
    }
  })

  it('accepts only a bounded workspaceId', () => {
    expect(getActiveIssuesRpc.input.safeParse({ workspaceId: 'w1' }).success).toBe(true)
    expect(getActiveIssuesRpc.input.safeParse({ workspaceId: '' }).success).toBe(false)
    expect(getActiveIssuesRpc.input.safeParse({ workspaceId: 'x'.repeat(257) }).success).toBe(false)
    expect(getActiveIssuesRpc.input.safeParse({ workspaceId: 'w1', extra: 1 }).success).toBe(false)
  })

  it('rpc_entry_accepts_unknown_attention', () => {
    const reply = { ...activeReply, entries: [{ workspaceId: 'w1', snapshot, attention: 'unknown' }] }

    expect(getActiveIssuesRpc.output.safeParse(reply).success).toBe(true)
  })

  it('rpc_entry_requires_a_known_attention_value_and_rejects_others', () => {
    const withAttention = (attention: unknown) => ({
      ...activeReply,
      entries: [{ workspaceId: 'w1', snapshot, attention }],
    })

    for (const attention of ['progressing', 'waiting_on_you', 'looping', 'unknown']) {
      expect(getActiveIssuesRpc.output.safeParse(withAttention(attention)).success).toBe(true)
    }
    expect(getActiveIssuesRpc.output.safeParse(withAttention('stuck')).success).toBe(false)
    expect(getActiveIssuesRpc.output.safeParse(withAttention(null)).success).toBe(false)
    expect(
      getActiveIssuesRpc.output.safeParse({ ...activeReply, entries: [{ workspaceId: 'w1', snapshot }] }).success,
    ).toBe(false)
  })
})
