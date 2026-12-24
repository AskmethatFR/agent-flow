import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import type { Snapshot } from '@agent-flow/core/snapshot'
import type { SnapshotReply } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from './snapshot-rpc.ts'
import type { SnapshotSchema } from './snapshot-rpc.ts'

type SchemaSnapshot = z.output<typeof SnapshotSchema>
type RpcReply = z.input<typeof getSnapshotRpc.output>

const snapshot: Snapshot = {
  issue: '#1',
  title: 'Plan',
  steps: [
    {
      id: 's1',
      title: 'Implementation',
      role: 'dev-a',
      status: 'in_progress',
      origin: 'proposed',
      timeSpent: { milliseconds: 60_000, label: '1 min' },
      decisions: [
        { title: 'Use a Map', why: 'safe keys', rejected: ['object'], role: 'dev-a', confidence: 'high' },
      ],
      omittedDecisions: 4,
      facts: [{ origin: 'declared', source: 'decisions.jsonl', label: 'Use a Map' }],
      omittedFacts: 6,
      ranTool: true,
    },
  ],
  currentStepId: 's1',
  currentAgent: { role: 'dev-a', state: 'running' },
  ci: { origin: 'verified', source: 'gh', headCommit: 'abc123', state: 'passed' },
  unattachedFacts: [{ origin: 'verified', source: 'vitest', label: '3 of 5 passed' }],
  omittedUnattachedFacts: 2,
  queue: [
    {
      id: 'r-1',
      step: 's1',
      role: 'dev-a',
      type: 'question',
      text: 'Which table?',
      options: ['orders', 'invoices'],
      blocking: true,
      waitingTime: { milliseconds: 2_280_000, label: '38 min' },
      origin: 'request',
    },
    {
      id: 'r-2',
      step: 's1',
      role: 'dev-a',
      type: 'question',
      text: 'Undated',
      options: [],
      blocking: false,
      waitingTime: null,
      origin: 'detected',
    },
  ],
  omittedRequests: 3,
  pendingTotal: 51,
  requestsUnreadable: true,
  errors: [
    { file: 'plan.json', location: 3, field: 'status', message: 'bad' },
    { file: 'plan.json', location: 'steps', field: null, message: 'bad' },
    { file: 'plan.json', location: null, field: null, message: 'bad' },
  ],
}

const summary = {
  segments: ['todo', 'contradicted', 'in_progress', 'done'] as const,
  stepPosition: 'Step 4 of 7',
  stepTitle: 'Implementation',
  stepTime: '38 min',
  scenarios: '3 of 5 scenarios green (verified)',
  contradictedClaims: '1 claim contradicted',
  proposedSteps: '1 proposed step',
  waiting: '4 decisions are waiting for you, the oldest for 68 min.',
}

describe('getSnapshotRpc', () => {
  it('is named get-snapshot, the closest name defineRpc accepts to getSnapshot', () => {
    expect(getSnapshotRpc.name).toBe('get-snapshot')
  })

  it('mirrors the core Snapshot field for field', () => {
    expectTypeOf<SchemaSnapshot>().toEqualTypeOf<Snapshot>()
    expectTypeOf<SnapshotReply>().toExtend<RpcReply>()
  })

  it('accepts a snapshot reply and a refusal', () => {
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })).toEqual({
      kind: 'snapshot',
      snapshot,
    })
    const refused = { kind: 'refused', reason: 'unknown-worktree' }
    expect(getSnapshotRpc.output.parse(refused)).toEqual(refused)
  })

  it('wire_keeps_the_phone_summary_and_accepts_it_absent', () => {
    const withSummary = { ...snapshot, summary }
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: withSummary })).toEqual({
      kind: 'snapshot',
      snapshot: withSummary,
    })
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })).toEqual({ kind: 'snapshot', snapshot })
    expectTypeOf<SchemaSnapshot>().toEqualTypeOf<Snapshot>()
  })

  it.each([
    ['an unknown segment', { ...summary, segments: ['todo', 'blocked'] }],
    ['segments that are not a list', { ...summary, segments: 'todo' }],
    ['a non-string position', { ...summary, stepPosition: 4 }],
    ['a non-string title', { ...summary, stepTitle: 4 }],
    ['a non-string time', { ...summary, stepTime: 38 }],
    ['non-string scenarios', { ...summary, scenarios: 3 }],
    ['non-string contradicted claims', { ...summary, contradictedClaims: 1 }],
    ['non-string proposed steps', { ...summary, proposedSteps: 1 }],
    ['a non-string waiting line', { ...summary, waiting: 4 }],
  ])('rejects a summary with %s', (_, badSummary) => {
    const bad = { ...snapshot, summary: badSummary }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('snapshot_wire_keeps_scenarios_and_accepts_absent_key', () => {
    const withScenarios = { ...snapshot, scenarios: { green: 3, total: 5 } }
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: withScenarios })).toEqual({
      kind: 'snapshot',
      snapshot: withScenarios,
    })
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })).toEqual({ kind: 'snapshot', snapshot })
  })

  it('step_position_survives_the_snapshot_wire', () => {
    const positioned = { ...snapshot, stepPosition: 'Step 3/6' }
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: positioned })).toEqual({
      kind: 'snapshot',
      snapshot: positioned,
    })
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot }).success).toBe(true)
    expect(
      getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: { ...snapshot, stepPosition: 3 } }).success,
    ).toBe(false)
  })

  it('branch_survives_the_snapshot_wire', () => {
    const withBranch = (worktreeBranch: unknown) => ({ kind: 'snapshot', snapshot: { ...snapshot, worktreeBranch } })
    expect(getSnapshotRpc.output.parse(withBranch('feat/magic-link'))).toEqual(withBranch('feat/magic-link'))
    expect(getSnapshotRpc.output.parse(withBranch(null))).toEqual(withBranch(null))
    for (const worktreeBranch of [1, true, {}, []]) {
      expect(getSnapshotRpc.output.safeParse(withBranch(worktreeBranch)).success).toBe(false)
    }
  })

  // Q8: an issue-level drift item has no step; its role is empty.
  it('accepts an issue-level queued item, whose step is null, and rejects a missing step', () => {
    const issueLevel = { ...snapshot, queue: [{ ...snapshot.queue[1], step: null, role: '' }] }
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: issueLevel })).toEqual({ kind: 'snapshot', snapshot: issueLevel })
    const { step: _, ...withoutStep } = snapshot.queue[1] as Snapshot['queue'][number]
    const bad = { ...snapshot, queue: [withoutStep] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['a missing origin', undefined],
    ['an unknown origin', 'agent'],
  ])('rejects a queued item with %s', (_, origin) => {
    const bad = { ...snapshot, queue: [{ ...snapshot.queue[0], origin }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the decisions of a step intact and rejects a bad confidence', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { steps: [{ decisions: snapshot.steps[0]?.decisions }] } })
    const bad = { ...snapshot, steps: [{ ...snapshot.steps[0], decisions: [{ title: 't', why: 'w', rejected: [], role: 'r', confidence: 'sure' }] }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each(['high', 'medium', 'low'])('keeps a decision of confidence %s', (confidence) => {
    const decision = { title: 't', why: 'w', rejected: [], role: 'r', confidence }
    const withConfidence = { ...snapshot, steps: [{ ...snapshot.steps[0], decisions: [decision] }] }
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: withConfidence })).toMatchObject({
      snapshot: { steps: [{ decisions: [decision] }] },
    })
  })

  it('keeps the omitted decisions count of a step and rejects a step without it', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { steps: [{ omittedDecisions: 4 }] } })
    const { omittedDecisions: _, ...withoutCount } = snapshot.steps[0] as Snapshot['steps'][number]
    const bad = { ...snapshot, steps: [withoutCount] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the omitted facts count of a step and rejects a step without it', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { steps: [{ omittedFacts: 6 }] } })
    const { omittedFacts: _, ...withoutCount } = snapshot.steps[0] as Snapshot['steps'][number]
    const bad = { ...snapshot, steps: [withoutCount] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['a negative count', -1],
    ['a fractional count', 1.5],
  ])('rejects %s of omitted facts', (_, omittedFacts) => {
    const bad = { ...snapshot, steps: [{ ...snapshot.steps[0], omittedFacts }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the tool-run signal of a step and rejects a step without it', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { steps: [{ ranTool: true }] } })
    const { ranTool: _, ...withoutSignal } = snapshot.steps[0] as Snapshot['steps'][number]
    const bad = { ...snapshot, steps: [withoutSignal] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['null', null],
    ['a number', 1],
    ['a string', 'true'],
  ])('rejects %s as the tool-run signal of a step', (_, ranTool) => {
    const bad = { ...snapshot, steps: [{ ...snapshot.steps[0], ranTool }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the unattached facts intact and rejects a snapshot without them', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { unattachedFacts: snapshot.unattachedFacts } })
    const { unattachedFacts: _, ...withoutFacts } = snapshot
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: withoutFacts }).success).toBe(false)
  })

  it('rejects an unattached fact with an unknown origin', () => {
    const bad = { ...snapshot, unattachedFacts: [{ origin: 'maybe', source: 'vitest', label: '3 of 5 passed' }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the omitted unattached facts count and rejects a snapshot without it', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { omittedUnattachedFacts: 2 } })
    const { omittedUnattachedFacts: _, ...withoutCount } = snapshot
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: withoutCount }).success).toBe(false)
  })

  it.each([
    ['a negative count', -1],
    ['a fractional count', 1.5],
    ['null', null],
  ])('rejects %s of omitted unattached facts', (_, omittedUnattachedFacts) => {
    const bad = { ...snapshot, omittedUnattachedFacts }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the queue and its omitted count intact and rejects a snapshot without the queue', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { queue: snapshot.queue, omittedRequests: 3 } })
    const { queue: _, ...withoutQueue } = snapshot
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: withoutQueue }).success).toBe(false)
  })

  it('wire_schema_keeps_step_title_and_mirrors_core_type', () => {
    const titled = { ...snapshot.queue[0], stepTitle: 'Implementation' }
    const withTitle = { ...snapshot, queue: [titled] }
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: withTitle })).toEqual({
      kind: 'snapshot',
      snapshot: withTitle,
    })
    const { stepTitle: _, ...withoutTitle } = titled
    expect(
      getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: { ...snapshot, queue: [withoutTitle] } }),
    ).toMatchObject({ snapshot: { queue: [{ id: 'r-1' }] } })
  })

  it.each([
    ['a negative count', -1],
    ['a fractional count', 1.5],
  ])('rejects %s of omitted requests', (_, omittedRequests) => {
    const bad = { ...snapshot, omittedRequests }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the pending total, allows it absent and rejects bad values', () => {
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })).toMatchObject({ snapshot: { pendingTotal: 51 } })
    const { pendingTotal: _, ...without } = snapshot
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: without })).toMatchObject({ snapshot: without })
    for (const pendingTotal of [-1, 1.5, '51', null]) {
      const bad = { ...snapshot, pendingTotal }
      expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
    }
  })

  it('keeps the unreadable-requests flag and rejects a snapshot without it', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { requestsUnreadable: true } })
    const { requestsUnreadable: _, ...withoutFlag } = snapshot
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: withoutFlag }).success).toBe(false)
  })

  it.each([
    ['a string', 'true'],
    ['a number', 1],
    ['null', null],
  ])('rejects %s as the unreadable-requests flag', (_, requestsUnreadable) => {
    const bad = { ...snapshot, requestsUnreadable }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['a string', 'true'],
    ['a number', 1],
    ['null', null],
  ])('rejects %s as the blocking flag of a queued request', (_, blocking) => {
    const bad = { ...snapshot, queue: [{ ...snapshot.queue[0], blocking }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('keeps the facts of a step intact', () => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })
    expect(parsed).toMatchObject({ snapshot: { steps: [{ facts: snapshot.steps[0]?.facts }] } })
  })

  it('wire_parses_a_contradicted_fact_and_types_stay_pinned', () => {
    const contradicted = {
      origin: 'contradicted',
      source: 'vitest',
      label: 'Marked done, but the latest run failed: 3 of 5 passed',
    } as const
    const withContradicted = { ...snapshot, steps: [{ ...snapshot.steps[0], facts: [contradicted] }] }
    const reply = { kind: 'snapshot', snapshot: withContradicted }
    expect(getSnapshotRpc.output.parse(reply)).toEqual(reply)
    expectTypeOf<SchemaSnapshot>().toEqualTypeOf<Snapshot>()
  })

  it('rejects an unknown fact origin', () => {
    const bad = { ...snapshot, steps: [{ ...snapshot.steps[0], facts: [{ origin: 'maybe', source: 'decisions.jsonl', label: 'Use a Map' }] }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('wire_keeps_a_fact_age_and_refuses_a_non_string_age', () => {
    const withAge = (age: unknown) => ({
      kind: 'snapshot',
      snapshot: { ...snapshot, steps: [{ ...snapshot.steps[0], facts: [{ origin: 'verified', source: 'vitest', label: 'tests: 2/7 PASS', age }] }] },
    })
    expect(getSnapshotRpc.output.parse(withAge('2 min ago'))).toEqual(withAge('2 min ago'))
    for (const age of [2, null]) expect(getSnapshotRpc.output.safeParse(withAge(age)).success).toBe(false)
  })

  it('rejects a step without facts', () => {
    const { facts: _, ...withoutFacts } = snapshot.steps[0] as Snapshot['steps'][number]
    const bad = { ...snapshot, steps: [withoutFacts] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['a negative count', -1],
    ['a fractional count', 1.5],
  ])('rejects %s of omitted decisions', (_, omittedDecisions) => {
    const bad = { ...snapshot, steps: [{ ...snapshot.steps[0], omittedDecisions }] }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['a running agent', { role: 'dev-a', state: 'running' }],
    ['a stopped agent', { role: 'dev-a', state: 'stopped' }],
    ['an unknown agent state', { role: 'dev-a', state: 'unknown' }],
    ['no agent', null],
  ])('keeps %s intact', (_, currentAgent) => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: { ...snapshot, currentAgent } })
    expect(parsed).toMatchObject({ snapshot: { currentAgent } })
  })

  it.each([
    ['a display state outside the set', { role: 'dev-a', state: 'idle' }],
    ['a missing role', { state: 'running' }],
    ['a missing state', { role: 'dev-a' }],
    ['a missing field', undefined],
  ])('rejects %s on the current agent', (_, currentAgent) => {
    const bad = { ...snapshot, currentAgent }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it.each([
    ['a passed fact', { origin: 'verified', source: 'gh', headCommit: 'abc123', state: 'passed' }],
    ['a failed fact', { origin: 'verified', source: 'gh', headCommit: 'abc123', state: 'failed' }],
    ['a pending fact', { origin: 'verified', source: 'gh', headCommit: 'abc123', state: 'pending' }],
    ['no fact', null],
  ])('keeps %s on the CI field intact', (_, ci) => {
    const parsed = getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: { ...snapshot, ci } })
    expect(parsed).toMatchObject({ snapshot: { ci } })
  })

  it.each([
    ['a state outside the set', { origin: 'verified', source: 'gh', headCommit: 'abc123', state: 'green' }],
    ['a declared origin', { origin: 'declared', source: 'gh', headCommit: 'abc123', state: 'passed' }],
    ['a missing head commit', { origin: 'verified', source: 'gh', state: 'passed' }],
    ['a missing source', { origin: 'verified', headCommit: 'abc123', state: 'passed' }],
    ['a missing state', { origin: 'verified', source: 'gh', headCommit: 'abc123' }],
    ['a missing field', undefined],
  ])('rejects %s on the CI field', (_, ci) => {
    const bad = { ...snapshot, ci }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })

  it('rejects an unknown refusal reason and an unknown kind', () => {
    expect(getSnapshotRpc.output.safeParse({ kind: 'refused', reason: 'nope' }).success).toBe(false)
    expect(getSnapshotRpc.output.safeParse({ kind: 'other' }).success).toBe(false)
  })

  it('accepts only a bounded workspaceId', () => {
    expect(getSnapshotRpc.input.safeParse({ workspaceId: 'w1' }).success).toBe(true)
    expect(getSnapshotRpc.input.safeParse({ workspaceId: '' }).success).toBe(false)
    expect(getSnapshotRpc.input.safeParse({ workspaceId: 'x'.repeat(257) }).success).toBe(false)
    expect(getSnapshotRpc.input.safeParse({ workspaceId: 'w1', extra: 1 }).success).toBe(false)
  })
})

// S22 (F2 of the feature barrier): the loop mark is additive and optional on the wire.
describe('getSnapshotRpc, the loop mark of a step (S22)', () => {
  const withLooping = (looping: unknown) => ({ ...snapshot, steps: [{ ...snapshot.steps[0], looping }] })

  it('keeps a step marked Looping and accepts a step without the key', () => {
    const marked = withLooping(true)
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: marked })).toMatchObject({
      snapshot: { steps: [{ looping: true }] },
    })
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot })).toEqual({ kind: 'snapshot', snapshot })
    expect(Object.hasOwn(snapshot.steps[0] as object, 'looping')).toBe(false)
  })

  it.each([
    ['a string', 'yes'],
    ['a number', 1],
    ['null', null],
  ])('rejects %s as the loop mark', (_, looping) => {
    const bad = withLooping(looping)
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })
})

describe('getSnapshotRpc, observed steps', () => {
  const observed = {
    ...snapshot,
    issue: null,
    title: null,
    stepSource: 'observed' as const,
    steps: [
      {
        ...snapshot.steps[0],
        origin: 'observed' as const,
        role: 'agentic-team:dev-mid',
        title: 'Dev lane T1 #1391',
      },
    ],
  }

  it('accepts an observed step and keeps stepSource', () => {
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: observed }).success).toBe(true)
    expect(getSnapshotRpc.output.parse({ kind: 'snapshot', snapshot: observed })).toEqual({
      kind: 'snapshot',
      snapshot: observed,
    })
  })

  it.each([
    ['plan', 'plan'],
    ['null', null],
    ['true', true],
  ])('rejects %s as stepSource', (_, stepSource) => {
    const bad = { ...observed, stepSource }
    expect(getSnapshotRpc.output.safeParse({ kind: 'snapshot', snapshot: bad }).success).toBe(false)
  })
})
