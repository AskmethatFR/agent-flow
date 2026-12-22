import { describe, expect, it } from 'vitest'
import { MAX_ERRORS, MAX_TEXT_LENGTH } from '../contracts/contract-error'
import { MAX_QUEUED_REQUESTS, queueOf } from './index'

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
        longWait: true,
        origin: 'request',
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

  const raisedMinutesBefore = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString()

  it.each([
    { minutes: 1, label: '1 min', longWait: undefined },
    { minutes: 29, label: '29 min', longWait: undefined },
    { minutes: 30, label: '30 min', longWait: true },
    { minutes: 68, label: '68 min', longWait: true },
  ])('queue_of_marks_long_wait_at_30_min_not_at_29 ($minutes min)', ({ minutes, label, longWait }) => {
    const { queue } = queueOf(requestLine({ at: raisedMinutesBefore(minutes) }), noAnswers, now)

    expect(queue[0]?.waitingTime).toEqual({ milliseconds: minutes * 60_000, label })
    expect(queue[0]?.longWait).toBe(longWait)
  })

  it('queue_of_no_long_wait_without_readable_raise_time', () => {
    const { queue } = queueOf(requestLine({ at: 'yesterday' }), noAnswers, now)

    expect(queue[0]?.waitingTime).toBeNull()
    expect(queue[0]?.longWait).toBeUndefined()
  })

  const requestsOf = (...lines: string[]): string => lines.join('\n')
  const idsOf = (requests: string): string[] => queueOf(requests, noAnswers, now).queue.map(({ id }) => id)

  it('lists the oldest request first, ties in file order', () => {
    const requests = requestsOf(
      requestLine({ id: 'r-a', at: '2026-10-22T10:20:00Z' }),
      requestLine({ id: 'r-b', at: '2026-10-22T10:05:00Z' }),
      requestLine({ id: 'r-c', at: '2026-10-22T10:20:00Z' }),
    )

    expect(idsOf(requests)).toEqual(['r-b', 'r-a', 'r-c'])
  })

  it('orders by instant, not by the text of the instant', () => {
    const requests = requestsOf(
      requestLine({ id: 'r-a', at: '2026-10-22T10:20:00Z' }),
      requestLine({ id: 'r-b', at: '2026-10-22T12:05:00+03:00' }),
    )

    expect(idsOf(requests)).toEqual(['r-b', 'r-a'])
  })

  it('lists a request whose instant is not readable after the others, in file order', () => {
    const requests = requestsOf(
      requestLine({ id: 'r-a', at: 'yesterday' }),
      requestLine({ id: 'r-b', at: '2026-10-22T10:20:00Z' }),
      requestLine({ id: 'r-c', at: 'last week' }),
    )

    expect(idsOf(requests)).toEqual(['r-b', 'r-a', 'r-c'])
  })

  it('keeps the order slot of a request raised after now, with no waiting time', () => {
    const { queue } = queueOf(
      requestsOf(
        requestLine({ id: 'r-a', at: '2026-10-22T11:00:00Z' }),
        requestLine({ id: 'r-b', at: '2026-10-22T12:00:00Z' }),
        requestLine({ id: 'r-c', at: '2026-10-22T10:20:00Z' }),
      ),
      noAnswers,
      now,
    )

    expect(queue.map(({ id, waitingTime }) => [id, waitingTime === null])).toEqual([
      ['r-c', false],
      ['r-a', true],
      ['r-b', true],
    ])
  })

  it('gives no request a waiting time and keeps the order when the clock is not a date', () => {
    const { queue, errors } = queueOf(
      requestsOf(
        requestLine({ id: 'r-a', at: '2026-10-22T10:20:00Z' }),
        requestLine({ id: 'r-b', at: '2026-10-22T10:05:00Z' }),
        requestLine({ id: 'r-c', at: 'yesterday' }),
      ),
      noAnswers,
      new Date(Number.NaN),
    )

    expect(queue.map(({ id, waitingTime }) => [id, waitingTime])).toEqual([
      ['r-b', null],
      ['r-a', null],
      ['r-c', null],
    ])
    expect(errors).toEqual([])
  })

  const shortInstant = '2026-10-22T10:00:00Z'
  // Every position of this text matches the start of an instant: the worst input for a regex read of it.
  const adversarialInstant = '2026-10-22T10:00:'.repeat(26_000)

  const manyRequestsAfter = (bigInstant: string, textPadding: string): string =>
    requestsOf(
      requestLine({ id: 'big', at: bigInstant, text: `Which table?${textPadding}` }),
      ...Array.from({ length: 3000 }, (_, index) => requestLine({ id: `r-${index}`, at: '2026-10-22T10:01:00Z' })),
    )

  const millisecondsToRead = (requests: string): number => {
    const began = performance.now()
    queueOf(requests, noAnswers, now)
    return performance.now() - began
  }

  it(
    'costs no more than a same-size file with a short instant when a request has a huge one and many follow',
    { timeout: 20_000 },
    () => {
      const adversarial = manyRequestsAfter(adversarialInstant, '')
      const baseline = manyRequestsAfter(shortInstant, 'a'.repeat(adversarialInstant.length - shortInstant.length))
      expect(adversarial.length).toBe(baseline.length)
      expect(adversarial.length).toBeLessThan(1_048_576)
      millisecondsToRead(baseline)
      millisecondsToRead(adversarial)
      let quickestAdversarial = Infinity
      let quickestBaseline = Infinity
      for (let round = 0; round < 3; round += 1) {
        quickestAdversarial = Math.min(quickestAdversarial, millisecondsToRead(adversarial))
        quickestBaseline = Math.min(quickestBaseline, millisecondsToRead(baseline))
      }
      expect(quickestAdversarial).toBeLessThan(quickestBaseline * 2)
      const { queue, omittedRequests, errors } = queueOf(adversarial, noAnswers, now)
      expect(errors).toEqual([])
      expect(queue).toHaveLength(50)
      expect(omittedRequests).toBe(2951)
    },
  )

  it('gives no waiting time to a request with a huge instant, listed last, when the cap leaves it carried', () => {
    const adversarial = requestsOf(
      requestLine({ id: 'big', at: adversarialInstant }),
      ...Array.from({ length: 49 }, (_, index) => requestLine({ id: `r-${index}`, at: '2026-10-22T10:01:00Z' })),
    )

    const { queue, omittedRequests, errors } = queueOf(adversarial, noAnswers, now)

    expect(errors).toEqual([])
    expect(queue).toHaveLength(50)
    expect(omittedRequests).toBe(0)
    expect(queue.at(-1)).toMatchObject({ id: 'big', waitingTime: null })
  })

  const responseLine = (id: string): string => JSON.stringify({ id, at: '2026-10-22T10:10:00Z', answer: 'The orders table.' })
  const twoRequests = requestsOf(requestLine({ id: 'r-1' }), requestLine({ id: 'r-2' }))

  it('drops the request that has an answer and keeps the others', () => {
    expect(queueOf(twoRequests, responseLine('r-1'), now).queue.map(({ id }) => id)).toEqual(['r-2'])
  })

  it('drops a request answered several times, with no error', () => {
    const answers = [responseLine('r-1'), responseLine('r-1'), responseLine('r-1')].join('\n')

    const { queue, errors } = queueOf(requestLine(), answers, now)

    expect(queue).toEqual([])
    expect(errors).toEqual([])
  })

  it('changes nothing for an answer to an id that is no request, with no error', () => {
    const { queue, errors } = queueOf(twoRequests, responseLine('r-9'), now)

    expect(queue.map(({ id }) => id)).toEqual(['r-1', 'r-2'])
    expect(errors).toEqual([])
  })

  it('reports a response line that is not JSON at its line, and the answer after it still settles its request', () => {
    const { queue, errors } = queueOf(twoRequests, ['not json', responseLine('r-1')].join('\n'), now)

    expect(queue.map(({ id }) => id)).toEqual(['r-2'])
    expect(errors).toEqual([{ file: 'responses.jsonl', location: 1, field: null, message: 'is not valid JSON' }])
  })

  it.each([
    ['has no answer', { id: 'r-1', at: '2026-10-22T10:10:00Z' }, 'answer'],
    ['has an id that is not a string', { id: 7, at: '2026-10-22T10:10:00Z', answer: 'x' }, 'id'],
  ])('leaves a request pending when its response line %s, and reports the line', (_case, response, field) => {
    const { queue, errors } = queueOf(twoRequests, JSON.stringify(response), now)

    expect(queue.map(({ id }) => id)).toEqual(['r-1', 'r-2'])
    expect(errors).toEqual([expect.objectContaining({ file: 'responses.jsonl', location: 1, field })])
  })

  it('reports the errors of requests.jsonl first, then those of responses.jsonl, each in file order', () => {
    const requests = requestsOf('not json', requestLine({ id: 'r-1' }), requestLine({ id: 'r-1' }))
    const responses = ['also not json', responseLine('r-9'), '{}'].join('\n')

    const { errors } = queueOf(requests, responses, now)

    expect(errors.map(({ file, location }) => [file, location])).toEqual([
      ['requests.jsonl', 1],
      ['requests.jsonl', 3],
      ['responses.jsonl', 1],
      ['responses.jsonl', 3],
    ])
  })

  it('does not echo the text of a bad line in its error', () => {
    const secret = 'secret-agent-text'
    const { errors } = queueOf(`${secret} one`, `${secret} two\n${JSON.stringify({ id: secret, answer: 1 })}`, now)

    expect(errors).toHaveLength(3)
    expect(JSON.stringify(errors)).not.toContain(secret)
  })

  it('reports a responses text over the length limit and keeps every request listed', () => {
    const { queue, errors } = queueOf(twoRequests, 'x'.repeat(MAX_TEXT_LENGTH + 1), now)

    expect(queue).toHaveLength(2)
    expect(errors).toEqual([
      { file: 'responses.jsonl', location: null, field: null, message: `exceeds ${MAX_TEXT_LENGTH} characters` },
    ])
  })

  it('reports at most the capped number of errors per file', () => {
    const { errors } = queueOf(requestLine(), Array.from({ length: MAX_ERRORS + 10 }, () => 'nope').join('\n'), now)

    expect(errors.filter(({ file }) => file === 'responses.jsonl')).toHaveLength(MAX_ERRORS + 1)
  })

  // r-1 is the oldest; the file lists the newest first, so the cap must follow the order, not the file.
  const pendingRequests = (count: number, answered = 0): { requests: string; responses: string } => {
    const ids = Array.from({ length: count }, (_, index) => `r-${count - index}`)
    return {
      requests: ids
        .map((id) => requestLine({ id, at: new Date(Date.UTC(2026, 9, 22, 8, 0, Number(id.slice(2)))).toISOString().replace('.000Z', 'Z') }))
        .join('\n'),
      responses: ids
        .slice(0, answered)
        .map(responseLine)
        .join('\n'),
    }
  }

  it('caps the queue at 50 requests', () => {
    expect(MAX_QUEUED_REQUESTS).toBe(50)
  })

  it.each([
    [49, 49, 0],
    [50, 50, 0],
    [51, 50, 1],
    [60, 50, 10],
  ])('carries the oldest of %i pending requests (%i) and counts the omitted (%i)', (pending, carried, omitted) => {
    const { requests } = pendingRequests(pending)

    const { queue, omittedRequests } = queueOf(requests, noAnswers, now)

    expect(queue.map(({ id }) => id)).toEqual(Array.from({ length: carried }, (_, index) => `r-${index + 1}`))
    expect(omittedRequests).toBe(omitted)
  })

  const reservedError = (location: number) => ({
    file: 'requests.jsonl',
    location,
    field: 'id',
    message: 'uses the reserved prefix drift:',
  })

  it('refuses a request whose id starts with drift:, lists the requests around it and counts it nowhere', () => {
    const requests = [requestLine({ id: 'r-1' }), requestLine({ id: 'drift:added_step:0123' }), requestLine({ id: 'r-2' })].join('\n')

    const { queue, omittedRequests, errors } = queueOf(requests, noAnswers, now)

    expect(queue.map(({ id }) => id)).toEqual(['r-1', 'r-2'])
    expect(omittedRequests).toBe(0)
    expect(errors).toEqual([reservedError(2)])
  })

  it.each([['drift'], ['Drift:x'], ['a-drift:x']])('lists a request whose id is %s, which is not the reserved prefix', (id) => {
    const { queue, errors } = queueOf(requestLine({ id }), noAnswers, now)

    expect(queue.map((request) => request.id)).toEqual([id])
    expect(errors).toEqual([])
  })

  it(`keeps at most ${MAX_ERRORS} errors on requests.jsonl, after its line errors, and one notice`, () => {
    const lines = ['{', ...Array.from({ length: MAX_ERRORS + 5 }, (_, index) => requestLine({ id: `drift:${index}` }))]

    const { queue, errors } = queueOf(lines.join('\n'), noAnswers, now)

    expect(queue).toEqual([])
    expect(errors).toHaveLength(MAX_ERRORS + 1)
    expect(errors[0]).toEqual({ file: 'requests.jsonl', location: 1, field: null, message: 'is not valid JSON' })
    expect(errors[1]).toEqual(reservedError(2))
    expect(errors[MAX_ERRORS]).toEqual({
      file: 'requests.jsonl',
      location: null,
      field: null,
      message: `too many errors, only the first ${MAX_ERRORS} are shown`,
    })
  })

  it('does not count the answered requests toward the cap', () => {
    const { requests, responses } = pendingRequests(55, 5)

    const { queue, omittedRequests } = queueOf(requests, responses, now)

    expect(queue).toHaveLength(50)
    expect(omittedRequests).toBe(0)
  })

  it('lists nothing and no error when the requests file is missing', () => {
    expect(queueOf({ unavailable: 'missing' }, noAnswers, now)).toEqual({
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: false,
      errors: [],
    })
  })

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', `exceeds ${MAX_TEXT_LENGTH} characters`],
  ] as const)('lists nothing, flags the file unreadable and reports one error when the requests file is %s', (unavailable, message) => {
    expect(queueOf({ unavailable }, noAnswers, now)).toEqual({
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: true,
      errors: [{ file: 'requests.jsonl', location: null, field: null, message }],
    })
  })

  it('does not flag the requests file unreadable when only a line is bad or the responses file is unreadable', () => {
    expect(queueOf(requestsOf('not json', requestLine()), { unavailable: 'unreadable' }, now).requestsUnreadable).toBe(false)
  })

  it.each([
    ['one past the size cap', MAX_TEXT_LENGTH + 1, true],
    ['at the size cap', MAX_TEXT_LENGTH, false],
  ] as const)('flags a requests text unreadable only when it is over the size cap (%s)', (_, length, flagged) => {
    const { queue, requestsUnreadable } = queueOf(' '.repeat(length), noAnswers, now)

    expect(queue).toEqual([])
    expect(requestsUnreadable).toBe(flagged)
  })

  it('reports no error when the responses file is missing and lists every request', () => {
    const { queue, errors } = queueOf(twoRequests, { unavailable: 'missing' }, now)

    expect(queue.map(({ id }) => id)).toEqual(['r-1', 'r-2'])
    expect(errors).toEqual([])
  })

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', `exceeds ${MAX_TEXT_LENGTH} characters`],
  ] as const)('keeps every request listed and reports one error when the responses file is %s', (unavailable, message) => {
    const { queue, omittedRequests, errors } = queueOf(twoRequests, { unavailable }, now)

    expect(queue.map(({ id }) => id)).toEqual(['r-1', 'r-2'])
    expect(omittedRequests).toBe(0)
    expect(errors).toEqual([{ file: 'responses.jsonl', location: null, field: null, message }])
  })

  it('reports the errors of the requests file, then the one of an unreadable responses file', () => {
    const { errors } = queueOf(requestsOf('not json', requestLine()), { unavailable: 'unreadable' }, now)

    expect(errors.map(({ file, message }) => [file, message])).toEqual([
      ['requests.jsonl', 'is not valid JSON'],
      ['responses.jsonl', 'cannot be read'],
    ])
  })
})
