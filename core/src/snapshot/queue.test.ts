import { describe, expect, it } from 'vitest'
import { queueOf } from './index'

const now = new Date('2026-10-22T10:38:00Z')
const noAnswers = { unavailable: 'missing' } as const

const requestLine = (overlay: Record<string, unknown> = {}): string =>
  JSON.stringify({
    id: 'r-1',
    at: '2026-10-22T10:00:00Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table?',
    blocking: true,
    ...overlay,
  })

describe('queueOf', () => {
  it('lists a request with no answer, its options defaulted to none and its waiting time', () => {
    const { queue, omittedRequests, errors } = queueOf(requestLine(), noAnswers, now)

    expect(queue).toEqual([
      {
        id: 'r-1',
        step: 's1',
        role: 'dev-a',
        type: 'question',
        text: 'Which table?',
        options: [],
        blocking: true,
        waitingTime: { milliseconds: 38 * 60_000, label: '38 min' },
      },
    ])
    expect(omittedRequests).toBe(0)
    expect(errors).toEqual([])
  })

  it('keeps the options the request carries and a non-blocking flag', () => {
    const { queue } = queueOf(requestLine({ options: ['a', 'b'], blocking: false }), noAnswers, now)

    expect(queue[0]).toMatchObject({ options: ['a', 'b'], blocking: false })
  })

  it('does not expose the raw instant of the request', () => {
    const { queue } = queueOf(requestLine(), noAnswers, now)

    expect(queue[0]).not.toHaveProperty('at')
  })

  it.each([
    ['an instant the request does not carry in ISO form', 'yesterday', now],
    ['a clock that is not a date', '2026-10-22T10:00:00Z', new Date(Number.NaN)],
    ['a request raised after now', '2026-10-22T10:38:01Z', now],
  ])('gives no waiting time for %s', (_case, at, readAt) => {
    const { queue } = queueOf(requestLine({ at }), noAnswers, readAt)

    expect(queue[0]?.waitingTime).toBeNull()
  })

  it('gives a waiting time of less than a minute for a request raised at now', () => {
    const { queue } = queueOf(requestLine({ at: '2026-10-22T10:38:00Z' }), noAnswers, now)

    expect(queue[0]?.waitingTime).toEqual({ milliseconds: 0, label: '< 1 min' })
  })

  it('lists nothing and no error when the requests file is missing', () => {
    expect(queueOf({ unavailable: 'missing' }, noAnswers, now)).toEqual({ queue: [], omittedRequests: 0, errors: [] })
  })

  it('lists nothing and one error when the requests file cannot be read', () => {
    expect(queueOf({ unavailable: 'unreadable' }, noAnswers, now)).toEqual({
      queue: [],
      omittedRequests: 0,
      errors: [{ file: 'requests.jsonl', location: null, field: null, message: 'cannot be read' }],
    })
  })
})
