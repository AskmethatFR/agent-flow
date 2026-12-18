import { describe, expect, it } from 'vitest'
import { buildSnapshot } from '../snapshot'
import type { Snapshot, SnapshotFiles } from '../snapshot'
import { attentionOf } from './attention'

const now = new Date('2026-12-01T10:00:00.000Z')

const plan = JSON.stringify({
  issue: '#42',
  title: 'Active issue',
  steps: [
    {
      id: 's1',
      title: 'Implementation',
      role: 'dev-a',
      status: 'in_progress',
      origin: 'planned',
      startedAt: '2026-12-01T09:00:00.000Z',
      endedAt: null,
    },
  ],
})

const requestLine = (blocking: boolean): string =>
  JSON.stringify({
    id: 'r-42',
    at: '2026-12-01T09:10:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table?',
    options: ['orders', 'invoices'],
    blocking,
  })

const failingLine = JSON.stringify({
  at: '2026-12-01T09:20:00.000Z',
  tool: 'vitest',
  step: 's1',
  attachment: 'role',
  role: 'dev-a',
  roleFrom: 'agent',
  passed: 0,
  total: 1,
  failedSuites: 0,
  failures: [{ test: 'core/src/example.test.ts > loops', fingerprint: '0'.repeat(32) }],
})

const failedRun = { step: 's1', text: failingLine }

type SignalOptions = {
  readonly requests?: 'none' | 'non-blocking' | 'blocking'
  readonly loopingStep?: boolean
}

const snapshotOf = ({ requests = 'none', loopingStep = false }: SignalOptions = {}): Snapshot =>
  buildSnapshot(
    {
      plan,
      ...(requests === 'none' ? {} : { requests: `${requestLine(requests === 'blocking')}\n` }),
      ...(loopingStep
        ? { verifiedFacts: { entries: [failedRun, failedRun, failedRun], unattached: [], errors: [] } }
        : {}),
    } satisfies SnapshotFiles,
    now,
  )

describe('attentionOf', () => {
  it('attention_progressing_when_host_attention_and_only_non_blocking_requests', () => {
    const snapshot = snapshotOf({ requests: 'non-blocking' })

    expect(attentionOf({ hostStatus: 'attention', snapshot })).toBe('progressing')
  })

  it('attention_waiting_on_you_when_host_needs_input_beats_looping_step', () => {
    const snapshot = snapshotOf({ loopingStep: true })

    expect(attentionOf({ hostStatus: 'needs_input', snapshot })).toBe('waiting_on_you')
  })

  it('attention_waiting_on_you_when_visible_blocking_request_beats_looping_step', () => {
    const snapshot = snapshotOf({ requests: 'blocking', loopingStep: true })

    expect(attentionOf({ hostStatus: 'running', snapshot })).toBe('waiting_on_you')
  })

  it('attention_looping_when_looping_step_and_no_blocking_input', () => {
    const snapshot = snapshotOf({ requests: 'non-blocking', loopingStep: true })

    expect(attentionOf({ hostStatus: 'running', snapshot })).toBe('looping')
  })
})
