import { describe, expect, it } from 'vitest'
import { waitingTimeFrom } from './time-spent'

const now = new Date('2026-10-22T10:38:00Z')
const instant = Date.parse('2026-10-22T10:00:00Z')

describe('waitingTimeFrom', () => {
  it('measures the time between an instant already read and now', () => {
    expect(waitingTimeFrom(instant, now)).toEqual({ milliseconds: 38 * 60_000, label: '38 min' })
  })

  it.each([
    ['an instant that could not be read', null, now],
    ['an instant after now', Date.parse('2026-10-22T10:38:01Z'), now],
    ['a clock that is not a date', instant, new Date(Number.NaN)],
  ])('gives no time for %s', (_case, raisedAt, readAt) => {
    expect(waitingTimeFrom(raisedAt, readAt)).toBeNull()
  })
})
