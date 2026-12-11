import { describe, expect, it } from 'vitest'
import { MAX_FAILURES, MAX_TEST_ID_LENGTH } from '../contracts/verified-facts'
import { readTestReport } from '../snapshot/test-report'
import { MAX_MESSAGE_LENGTH, byTestId, failuresOf, normalisedMessage } from './failure'

// Test list (slice S21):
// - a red vitest report gives one failure per failed test: `<file> > <fullName>` and the fingerprint
//   of its failure messages, joined by a newline; never the message itself
// - a green vitest report and a cucumber-js report give no failures field
// - only status failed counts
// - malformed suites, assertions, names and messages are skipped, the report is still read
// - failures are sorted by test id across suites; failures of one id keep their report order
// - a test id at MAX_TEST_ID_LENGTH is kept, one past it is dropped, before the cap counts
// - at most MAX_FAILURES failures, the smallest ids
// - (S24) a message is normalised before it is fingerprinted: paths, clock times, durations and ANSI
//   colour codes are noise, so two messages that differ only in them share one fingerprint
// - (S24) the normalisation reads at most MAX_MESSAGE_LENGTH characters and runs in linear time
// - Security F1: the id names the file the capture gives back for the suite name (a path relative to
//   the worktree); a test whose file the capture refuses is dropped before the bounds apply

// A stand-in for the capture's hash: shows which message was fingerprinted.
const fingerprintOf = (message: string): string => `fp(${message})`

// Zero-padded, so the report order of these ids is also their sorted order (Dev-lead F2).
const failsId = (index: number): string => `fails ${String(index).padStart(2, '0')}`

// A stand-in for the capture's relative path: these tests name their suites already relative.
const sameFile = (file: string): string => file

const assertionOf = (fullName: unknown, status: unknown, failureMessages: unknown): Record<string, unknown> => ({
  ancestorTitles: [],
  fullName,
  status,
  title: fullName,
  failureMessages,
})

const vitestReport = (testResults: unknown): string =>
  JSON.stringify({ numTotalTests: 3, numPassedTests: 1, numFailedTests: 2, numFailedTestSuites: 1, testResults })

const failuresOfReport = (
  text: string,
  fileOf: (file: string) => string | undefined = sameFile,
): ReturnType<typeof failuresOf> => {
  const read = readTestReport(text)
  if (!read.accepted) throw new Error(`the report was refused: ${read.message}`)
  return failuresOf(read.failedTests, fingerprintOf, fileOf)
}

const scenarioTag = (id: string) => ({ name: `@scenario:${id}` })
const failedStep = (message: string) => ({ result: { status: 'failed', error_message: message } })
const cucumberReport = (elements: unknown[], uri: unknown = 'features/phase-4/queue-core.feature'): string =>
  JSON.stringify([{ uri, elements }])

describe('failuresOf', () => {
  // Slice S25: a failed cucumber-js scenario is `<feature uri>:<scenario id>`, its message fingerprinted like a vitest one.
  it('names a failed cucumber-js scenario by its feature and scenario id, with the fingerprint of its message', () => {
    const text = cucumberReport([
      { tags: [{ name: '@x' }, scenarioTag('S4')], steps: [{ result: { status: 'passed' } }, failedStep('boom at /tmp/a/x.ts:1')] },
      { tags: [scenarioTag('S5')], steps: [{ result: { status: 'passed' } }] },
    ])
    expect(failuresOfReport(text)).toEqual({
      failures: [{ test: 'features/phase-4/queue-core.feature:S4', fingerprint: 'fp(boom at <path>)' }],
    })
  })

  it('reads the scenario id from the first @scenario tag, past tags of another shape', () => {
    const tags = [null, { name: 7 }, { name: '@scenarios' }, scenarioTag('S4'), scenarioTag('S9')]
    expect(failuresOfReport(cucumberReport([{ tags, steps: [{ result: { status: 'failed', error_message: 'a' } }, failedStep('b')] }]))).toEqual({
      failures: [{ test: 'features/phase-4/queue-core.feature:S4', fingerprint: 'fp(a)' }],
    })
  })

  it.each([
    ['no tags field', cucumberReport([{ steps: [failedStep('boom')] }])],
    ['no @scenario tag', cucumberReport([{ tags: [], steps: [failedStep('boom')] }])],
    ['no error message', cucumberReport([{ tags: [scenarioTag('S4')], steps: [{ result: { status: 'failed' } }] }])],
    ['a feature with no string uri', cucumberReport([{ tags: [scenarioTag('S4')], steps: [failedStep('boom')] }], 7)],
  ])('reads no failed test of a cucumber-js report with %s', (_case, text) => {
    expect(readTestReport(text)).toMatchObject({ accepted: true, failedTests: [] })
  })

  it('skips a cucumber-js scenario with no tags field', () => {
    expect(failuresOfReport(cucumberReport([{ steps: [failedStep('boom')] }]))).toEqual({})
  })

  it('skips a cucumber-js feature with no uri or elements', () => {
    expect(failuresOfReport(JSON.stringify([{ elements: [] }, { uri: 'a.feature', elements: [] }]))).toEqual({})
    expect(failuresOfReport(cucumberReport([{ tags: [scenarioTag('S4')], steps: [failedStep('boom')] }], 7))).toEqual({})
  })

  it('names the test by the file the capture gives back for its suite name', () => {
    const text = vitestReport([{ name: '/home/dev/w/a.test.ts', assertionResults: [assertionOf('one', 'failed', ['boom'])] }])
    expect(failuresOfReport(text, (file) => `rel(${file})`)).toEqual({
      failures: [{ test: 'rel(/home/dev/w/a.test.ts) > one', fingerprint: 'fp(boom)' }],
    })
  })

  it('drops a failed test whose file the capture refuses, before the cap counts', () => {
    const refused = { name: '/elsewhere/x.test.ts', assertionResults: [assertionOf('out', 'failed', ['boom'])] }
    const kept = Array.from({ length: MAX_FAILURES }, (_, index) => assertionOf(failsId(index), 'failed', [`boom ${index}`]))
    const text = vitestReport([refused, { name: 'a.test.ts', assertionResults: kept }])
    const fileOf = (file: string): string | undefined => (file.startsWith('/elsewhere/') ? undefined : file)
    expect(failuresOfReport(text, fileOf)).toEqual({
      failures: kept.map((_, index) => ({ test: `a.test.ts > ${failsId(index)}`, fingerprint: `fp(boom ${index})` })),
    })
  })

  it('bounds the test id the capture gives back, not the suite name', () => {
    const text = vitestReport([{ name: 'a.test.ts', assertionResults: [assertionOf('one', 'failed', ['boom'])] }])
    expect(failuresOfReport(text, () => 'x'.repeat(MAX_TEST_ID_LENGTH))).toEqual({})
  })

  it('gives one failure per failed vitest test, with its id and the fingerprint of its message', () => {
    const text = vitestReport([
      {
        name: 'core/src/drift/loop.test.ts',
        assertionResults: [assertionOf('counts three', 'failed', ['expected 2 to be 3'])],
      },
    ])
    expect(failuresOfReport(text)).toEqual({
      failures: [{ test: 'core/src/drift/loop.test.ts > counts three', fingerprint: 'fp(expected 2 to be 3)' }],
    })
  })

  it.each([
    ['a green vitest report', vitestReport([{ name: 'a.test.ts', assertionResults: [assertionOf('passes', 'passed', [])] }])],
    ['a vitest report with no test', vitestReport([])],
    ['a red cucumber-js scenario with no @scenario tag', cucumberReport([{ tags: [], steps: [failedStep('boom')] }])],
    ['a red cucumber-js scenario with no error message', cucumberReport([{ tags: [scenarioTag('S4')], steps: [{ result: { status: 'failed' } }] }])],
    ['a green cucumber-js scenario', cucumberReport([{ tags: [scenarioTag('S4')], steps: [{ result: { status: 'passed' } }] }])],
  ])('gives no failures field for %s', (_case, text) => {
    expect(failuresOfReport(text)).toEqual({})
  })

  it('keeps the failed tests only, sorted by id across suites, each message list joined by a newline', () => {
    const text = vitestReport([
      {
        name: 'a.test.ts',
        assertionResults: [
          assertionOf('one', 'failed', ['first', 'second']),
          ...['passed', 'skipped', 'pending', 'todo'].map((status) => assertionOf(status, status, ['not a failure'])),
        ],
      },
      { name: 'b.test.ts', assertionResults: [assertionOf('two', 'failed', ['third'])] },
    ])
    expect(failuresOfReport(text)).toEqual({
      failures: [
        { test: 'a.test.ts > one', fingerprint: 'fp(first\nsecond)' },
        { test: 'b.test.ts > two', fingerprint: 'fp(third)' },
      ],
    })
  })

  // A hostile or broken report still gives its counts: only the entries that are not a failed test
  // with a string id and string messages are skipped.
  it('gives no failures field for testResults that is not an array', () => {
    expect(failuresOfReport(vitestReport({ name: 'a.test.ts' }))).toEqual({})
    expect(readTestReport(vitestReport({ name: 'a.test.ts' }))).toMatchObject({ accepted: true, failedTests: [] })
  })

  it.each([
    ['a suite that is not an object', 'a.test.ts'],
    ['a suite that is null', null],
    ['a suite without assertionResults', { name: 'a.test.ts' }],
    ['assertionResults that is not an array', { name: 'a.test.ts', assertionResults: 'x' }],
    ['an assertion that is not an object', { name: 'a.test.ts', assertionResults: [null] }],
    ['a suite name that is not a string', { name: 7, assertionResults: [assertionOf('one', 'failed', ['boom'])] }],
    ['a fullName that is not a string', { name: 'a.test.ts', assertionResults: [assertionOf(7, 'failed', ['boom'])] }],
    ['failureMessages that is not an array', { name: 'a.test.ts', assertionResults: [assertionOf('one', 'failed', 'boom')] }],
    ['a failure message that is not a string', { name: 'a.test.ts', assertionResults: [assertionOf('one', 'failed', ['boom', 7])] }],
  ])('skips %s and still reads the report', (_case, suite) => {
    const text = vitestReport([suite, { name: 'b.test.ts', assertionResults: [assertionOf('two', 'failed', ['third'])] }])
    let result: ReturnType<typeof failuresOf> | undefined
    expect(() => {
      result = failuresOfReport(text)
    }).not.toThrow()
    expect(result).toEqual({ failures: [{ test: 'b.test.ts > two', fingerprint: 'fp(third)' }] })
    // The parser itself lists the failed test of the well-formed suite only, never a stand-in entry.
    expect(readTestReport(text)).toMatchObject({
      accepted: true,
      failedTests: [{ file: 'b.test.ts', name: 'two', message: 'third' }],
    })
  })

  // A cut id could merge two tests into one key and raise a false loop; a dropped one only misses it.
  it('keeps a test id of MAX_TEST_ID_LENGTH characters and drops a longer one', () => {
    const name = 'a.test.ts'
    const fullNameOf = (length: number): string => 'x'.repeat(length - `${name} > `.length)
    const text = vitestReport([
      {
        name,
        assertionResults: [
          assertionOf(fullNameOf(MAX_TEST_ID_LENGTH + 1), 'failed', ['too long']),
          assertionOf(fullNameOf(MAX_TEST_ID_LENGTH), 'failed', ['at the bound']),
        ],
      },
    ])
    expect(failuresOfReport(text)).toEqual({
      failures: [{ test: `${name} > ${fullNameOf(MAX_TEST_ID_LENGTH)}`, fingerprint: 'fp(at the bound)' }],
    })
  })

  it('gives no failures field when every failed test id is too long', () => {
    const text = vitestReport([
      { name: 'a.test.ts', assertionResults: [assertionOf('x'.repeat(MAX_TEST_ID_LENGTH), 'failed', ['boom'])] },
    ])
    expect(failuresOfReport(text)).toEqual({})
  })

  // Security F1 on #235: the bound counts the id as the line writes it, so the writer never builds a
  // line the contract refuses.
  it('drops a test id within the bound in characters but past it once JSON-escaped', () => {
    const control = '\u0001'.repeat(100)
    const text = vitestReport([
      {
        name: 'a.test.ts',
        assertionResults: [assertionOf(control, 'failed', ['escaped']), assertionOf('fails', 'failed', ['boom'])],
      },
    ])
    expect(`a.test.ts > ${control}`.length).toBeLessThan(MAX_TEST_ID_LENGTH)
    expect(failuresOfReport(text)).toEqual({ failures: [{ test: 'a.test.ts > fails', fingerprint: 'fp(boom)' }] })
  })

  it.each([
    [MAX_FAILURES, MAX_FAILURES],
    [MAX_FAILURES + 1, MAX_FAILURES],
  ])('keeps the first MAX_FAILURES of %i failed tests, counting only the ids in the bound', (count, kept) => {
    const tooLong = assertionOf('x'.repeat(MAX_TEST_ID_LENGTH), 'failed', ['too long'])
    const failed = Array.from({ length: count }, (_, index) => assertionOf(failsId(index), 'failed', [`boom ${index}`]))
    const text = vitestReport([{ name: 'a.test.ts', assertionResults: [tooLong, ...failed] }])
    const expected = failed.slice(0, kept).map((_, index) => ({ test: `a.test.ts > ${failsId(index)}`, fingerprint: `fp(boom ${index})` }))
    expect(failuresOfReport(text)).toEqual({ failures: expected })
  })

  // Dev-lead F2: vitest may order suites by completion under parallel workers, so the same red run
  // must keep the same failures whatever the report order: the smallest ids, sorted.
  it('keeps the MAX_FAILURES smallest test ids, sorted, whatever the report order', () => {
    const ids = Array.from({ length: MAX_FAILURES + 1 }, (_, index) => `fails ${String(index).padStart(2, '0')}`)
    const suiteOf = (order: readonly string[]) =>
      vitestReport([{ name: 'a.test.ts', assertionResults: order.map((id) => assertionOf(id, 'failed', [`boom ${id}`])) }])
    const expected = {
      failures: ids.slice(0, MAX_FAILURES).map((id) => ({ test: `a.test.ts > ${id}`, fingerprint: `fp(boom ${id})` })),
    }
    expect(failuresOfReport(suiteOf([...ids].reverse()))).toEqual(expected)
    expect(failuresOfReport(suiteOf(ids))).toEqual(expected)
  })

  it('drops a failed test whose file the capture refuses, with no cap in play', () => {
    const text = vitestReport([
      { name: '/elsewhere/x.test.ts', assertionResults: [assertionOf('out', 'failed', ['boom'])] },
      { name: 'z.test.ts', assertionResults: [assertionOf('in', 'failed', ['kept'])] },
    ])
    const fileOf = (file: string): string | undefined => (file.startsWith('/elsewhere/') ? undefined : file)
    expect(failuresOfReport(text, fileOf)).toEqual({ failures: [{ test: 'z.test.ts > in', fingerprint: 'fp(kept)' }] })
  })

  // The order is a full comparator by UTF-16 code units: the sort result must not hang on how the
  // engine reads a 0 against a 1.
  it.each([
    ['a', 'b', -1],
    ['b', 'a', 1],
    ['a', 'a', 0],
  ])('orders the test id %j against %j as %i', (first, second, order) => {
    expect(byTestId({ test: first }, { test: second })).toBe(order)
  })

  it('keeps failures of one test id in report order', () => {
    const text = vitestReport([
      { name: 'b.test.ts', assertionResults: [assertionOf('same', 'failed', ['first'])] },
      { name: 'a.test.ts', assertionResults: [assertionOf('other', 'failed', ['boom'])] },
      { name: 'b.test.ts', assertionResults: [assertionOf('same', 'failed', ['second'])] },
    ])
    expect(failuresOfReport(text)).toEqual({
      failures: [
        { test: 'a.test.ts > other', fingerprint: 'fp(boom)' },
        { test: 'b.test.ts > same', fingerprint: 'fp(first)' },
        { test: 'b.test.ts > same', fingerprint: 'fp(second)' },
      ],
    })
  })
})

describe('normalisedMessage', () => {
  const ESC = String.fromCharCode(27)

  it.each([
    ['boom at /tmp/a1/x.ts:12', 'boom at /tmp/b2/x.ts:98'],
    ['boom 12:01:33', 'boom 13:15:02'],
    ['boom 12:01', 'boom 13:15'],
    ['boom after 41 ms', 'boom after 1203 ms'],
    ['boom after 1.5s', 'boom after 20 s'],
    [`${ESC}[31mboom${ESC}[39m`, 'boom'],
    [`${ESC}[1;31mboom${ESC}[0m`, 'boom'],
  ])('gives %j and %j the same text', (first, second) => {
    expect(normalisedMessage(first)).toBe(normalisedMessage(second))
  })

  it.each([
    ['expected 2 to be 3', 'expected 2 to be 4'],
    ['boom at /tmp/a.ts', 'bang at /tmp/a.ts'],
    ['boom after 41 msg', 'boom after 87 msg'],
    ['boom 12:01', 'boom 12'],
  ])('keeps %j and %j apart', (first, second) => {
    expect(normalisedMessage(first)).not.toBe(normalisedMessage(second))
  })

  it.each([
    ['boom at /tmp/a1/x.ts:12', 'boom at <path>'],
    ['boom 12:01:33', 'boom <time>'],
    ['boom 9:15', 'boom <time>'],
    ['boom after 41 ms', 'boom after <duration>'],
    ['boom after 1.55s', 'boom after <duration>'],
  ])('writes %j as %j', (message, expected) => {
    expect(normalisedMessage(message)).toBe(expected)
  })

  it('leaves a message without noise as it is', () => {
    expect(normalisedMessage('expected 2 to be 3')).toBe('expected 2 to be 3')
  })

  it('reads at most MAX_MESSAGE_LENGTH characters', () => {
    expect(normalisedMessage('a'.repeat(MAX_MESSAGE_LENGTH + 5))).toBe('a'.repeat(MAX_MESSAGE_LENGTH))
  })

  it.each([
    ['GET /a 404', 'GET /b 404'],
    ['GET /api/users 404', 'GET /api/orders 404'],
    ['at /tmp/a1/build', 'at /tmp/b2/build'],
    ["expected '/login' to be '/home'", "expected '/home' to be '/login'"],
  ])('keeps the routes and extensionless paths of %j and %j apart', (first, second) => {
    expect(normalisedMessage(first)).not.toBe(normalisedMessage(second))
  })

  it.each([
    ['and/or', 'and/or'],
    ['GET /api/users 404', 'GET /api/users 404'],
    ['at /tmp/a1/build', 'at /tmp/a1/build'],
    ['at /x.ts:3', 'at <path>'],
    ['at /tmp/long-name.ts', 'at <path>'],
    ['at /tmp/a.b/x.test.ts', 'at <path>'],
    ['at /tmp/a1/x.ts:12:5 now', 'at <path> now'],
    ['boom 12:01:33.123', 'boom <time>'],
    ['boom a2s', 'boom a2s'],
  ])('writes %j as %j', (message, expected) => {
    expect(normalisedMessage(message)).toBe(expected === message ? message : expected)
  })

  it('cuts after the colour codes are stripped, so coloured and plain runs cut alike', () => {
    const plain = `${'a'.repeat(MAX_MESSAGE_LENGTH)}b`
    expect(normalisedMessage(`${`${ESC}[31m`.repeat(100)}${plain}`)).toBe(normalisedMessage(plain))
  })
})

describe('failuresOf, noisy messages', () => {
  it('fingerprints the normalised message', () => {
    const text = vitestReport([
      { name: 'a.test.ts', assertionResults: [assertionOf('one', 'failed', ['boom after 41 ms'])] },
    ])
    expect(failuresOfReport(text)).toEqual({ failures: [{ test: 'a.test.ts > one', fingerprint: `fp(${normalisedMessage('boom after 87 ms')})` }] })
  })
})
