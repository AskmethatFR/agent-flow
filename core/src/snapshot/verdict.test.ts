import { describe, expect, it } from 'vitest'
import { verdictOf } from './verdict'
import type { VerdictInput } from './verdict'

const inputOf = (overrides: Partial<VerdictInput> = {}): VerdictInput => ({
  steps: Array.from({ length: 7 }, (_, index) => ({
    id: `s${index + 1}`,
    title: index === 3 ? 'Implementation' : `Step ${index + 1}`,
    status: index === 3 ? 'in_progress' : 'todo',
    origin: 'planned',
    timeSpent: index === 3 ? { milliseconds: 2_280_000, label: '38 min' } : null,
  })),
  currentStepId: 's4',
  queue: [],
  omittedRequests: 0,
  requestsUnreadable: false,
  ...overrides,
})

describe('verdictOf', () => {
  it('verdict_reads_step_position_title_and_minutes', () => {
    expect(verdictOf(inputOf())).toBe('Step 4 of 7, Implementation for 38 min; nothing is waiting for you.')
  })

  it('verdict_joins_the_verified_scenarios_before_the_waiting_clause', () => {
    const input = inputOf({ scenarios: { green: 3, total: 5 }, queue: [{ waitingTime: null }] })
    expect(verdictOf(input)).toBe(
      'Step 4 of 7, Implementation for 38 min; 3 of 5 scenarios green (verified); 1 decision is waiting for you.',
    )
  })

  it.each([
    [{ currentStepId: null }, 'Nothing is waiting for you.'],
    [{ currentStepId: null, requestsUnreadable: true }, ''],
    [{ requestsUnreadable: true }, 'Step 4 of 7, Implementation for 38 min.'],
  ])('verdict_stays_one_sentence_when_a_clause_is_missing', (overrides, expected) => {
    expect(verdictOf(inputOf(overrides))).toBe(expected)
  })

  it('step_awaiting_approval_left_out_of_position_and_total', () => {
    const input = inputOf()
    const planned = input.steps.slice(0, 6)
    const awaiting = {
      id: 'p1',
      title: 'Proposed',
      status: 'todo' as const,
      origin: 'proposed' as const,
      timeSpent: null,
    }
    const steps = [...planned.slice(0, 3), awaiting, ...planned.slice(3)]
    expect(verdictOf({ ...input, steps }).startsWith('Step 4 of 6, Implementation for 38 min;')).toBe(true)
  })

  it('current_step_awaiting_approval_gives_no_position', () => {
    const input = inputOf()
    const steps = input.steps.map((step) =>
      step.id === 's4' ? { ...step, status: 'todo' as const, origin: 'proposed' as const, timeSpent: null } : step,
    )
    const verdict = () => verdictOf({ ...input, steps })
    expect(verdict).not.toThrow()
    expect(verdict()).not.toContain('Step ')
  })

  it('no_step_in_progress_gives_only_the_waiting_part', () => {
    const verdict = verdictOf(
      inputOf({ currentStepId: null, queue: [{ waitingTime: { milliseconds: 720_000, label: 'ignored' } }] }),
    )
    expect(verdict).toBe('1 decision is waiting for you, the oldest for 12 min.')
  })

  it.each([
    [2_339_999, '38 min'],
    [59_999, 'less than 1 min'],
    [60_000, '1 min'],
  ])('verdict_minutes_are_whole_minutes_and_under_one_minute_reads_less_than_one', (milliseconds, expected) => {
    const input = inputOf()
    const steps = input.steps.map((step) =>
      step.id === 's4' ? { ...step, timeSpent: { milliseconds, label: 'ignored' } } : step,
    )
    expect(verdictOf({ ...input, steps })).toContain(`Implementation for ${expected};`)
  })

  it('current_step_without_time_drops_the_for_part', () => {
    const input = inputOf()
    const steps = input.steps.map((step) => (step.id === 's4' ? { ...step, timeSpent: null } : step))
    const verdict = verdictOf({ ...input, steps })
    expect(verdict).toContain('Step 4 of 7, Implementation;')
    expect(verdict).not.toContain('Implementation for')
  })

  it.each([
    ['x'.repeat(300), `${'x'.repeat(199)}\u2026`],
    ['x'.repeat(200), 'x'.repeat(200)],
    ['   ', 'Untitled step'],
  ])('long_title_capped_and_blank_title_reads_untitled_step', (title, expected) => {
    const input = inputOf()
    const steps = input.steps.map((step) => (step.id === 's4' ? { ...step, title } : step))
    expect(verdictOf({ ...input, steps })).toContain(`Step 4 of 7, ${expected} for 38 min;`)
  })

  it('verdict_one_waiting_item_is_singular_with_oldest_wait', () => {
    const verdict = verdictOf(inputOf({ queue: [{ waitingTime: { milliseconds: 720_000, label: 'ignored' } }] }))
    expect(verdict.endsWith('1 decision is waiting for you, the oldest for 12 min.')).toBe(true)
  })

  it('verdict_counts_requests_detected_items_and_omitted_plural_with_oldest', () => {
    const queue = [
      { waitingTime: { milliseconds: 4_080_000, label: 'ignored' }, origin: 'request' as const },
      { waitingTime: null, origin: 'detected' as const },
    ]
    const verdict = verdictOf(inputOf({ queue, omittedRequests: 2 }))
    expect(verdict.endsWith('4 decisions are waiting for you, the oldest for 68 min.')).toBe(true)
  })

  it('unreadable_raised_times_drop_the_oldest_part', () => {
    const verdict = verdictOf(inputOf({ queue: [{ waitingTime: null }, { waitingTime: null }] }))
    expect(verdict.endsWith('2 decisions are waiting for you.')).toBe(true)
    expect(verdict).not.toContain('oldest')
  })

  it('verdict_says_nothing_is_waiting_on_an_empty_queue', () => {
    expect(verdictOf(inputOf()).endsWith('nothing is waiting for you.')).toBe(true)
  })
})
