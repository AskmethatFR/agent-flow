import { describe, expect, it } from 'vitest'
import { verdictOf } from './verdict'
import type { VerdictInput } from './verdict'

const inputOf = (overrides: Partial<VerdictInput> = {}): VerdictInput => ({
  steps: Array.from({ length: 7 }, (_, index) => ({
    id: `s${index + 1}`,
    title: index === 3 ? 'Implementation' : `Step ${index + 1}`,
    timeSpent: index === 3 ? { milliseconds: 2_280_000, label: '38 min' } : null,
  })),
  currentStepId: 's4',
  queue: [],
  omittedRequests: 0,
  ...overrides,
})

describe('verdictOf', () => {
  it('verdict_reads_step_position_title_and_minutes', () => {
    expect(verdictOf(inputOf())).toContain('Step 4 of 7, Implementation for 38 min.')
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
    expect(verdictOf({ ...input, steps })).toContain(`Implementation for ${expected}.`)
  })

  it('current_step_without_time_drops_the_for_part', () => {
    const input = inputOf()
    const steps = input.steps.map((step) => (step.id === 's4' ? { ...step, timeSpent: null } : step))
    const verdict = verdictOf({ ...input, steps })
    expect(verdict).toContain('Step 4 of 7, Implementation.')
    expect(verdict).not.toContain('Implementation for')
  })

  it.each([
    ['x'.repeat(300), `${'x'.repeat(199)}\u2026`],
    ['x'.repeat(200), 'x'.repeat(200)],
    ['   ', 'Untitled step'],
  ])('long_title_capped_and_blank_title_reads_untitled_step', (title, expected) => {
    const input = inputOf()
    const steps = input.steps.map((step) => (step.id === 's4' ? { ...step, title } : step))
    expect(verdictOf({ ...input, steps })).toContain(`Step 4 of 7, ${expected} for 38 min.`)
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

  it('verdict_says_nothing_is_waiting_on_an_empty_queue', () => {
    expect(verdictOf(inputOf()).endsWith('Nothing is waiting for you.')).toBe(true)
  })
})
