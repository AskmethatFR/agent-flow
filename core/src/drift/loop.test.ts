import { describe, expect, it } from 'vitest'
import { digestOf } from './digest'
import { loopingStepsOf, runsOf } from './loop'
import type { FactRun } from './loop'

// Test list (slice S22):
// - loopingStepsOf: three runs in a row with the same fingerprint mark the step; two do not; a
//   different fingerprint restarts the streak; a run without the failing test resets it (Q3);
//   failures on different steps never add up (S7); one looping test marks the step while another
//   test that fails once does not; a streak counts again after a reset; no runs mark nothing
// - runsOf: a valid verified-facts line becomes one run of its step, with or without failures;
//   a line that is not a valid entry, or whose step differs from its entry's, is no run
// - F1 of the S22 barrier: one run counts once per test, whatever the number of entries it carries

const fingerprintOf = (message: string): string => digestOf(message)

const test = 'a.test.ts > one'

// A run of `step` in which `test` fails with `message`.
const runOn = (step: string, message: string): FactRun => ({
  step,
  failures: [{ test, fingerprint: fingerprintOf(message) }],
})

const withoutFailures = (step: string): FactRun => ({ step, failures: [] })

const looping = (runs: readonly FactRun[]): ReadonlySet<string> => loopingStepsOf(runs)

describe('loopingStepsOf', () => {
  it('marks the step when the same test fails three runs in a row with the same fingerprint', () => {
    expect(looping([runOn('s2', 'boom'), runOn('s2', 'boom'), runOn('s2', 'boom')])).toEqual(new Set(['s2']))
  })

  it('marks no step for two runs in a row', () => {
    expect(looping([runOn('s2', 'boom'), runOn('s2', 'boom')])).toEqual(new Set())
  })

  it('marks no step when the fingerprint changes between runs', () => {
    expect(looping([runOn('s2', 'boom'), runOn('s2', 'boom'), runOn('s2', 'a different boom')])).toEqual(new Set())
  })

  it('marks no step when a run without the failing test falls between the failing runs', () => {
    expect(
      looping([runOn('s2', 'boom'), runOn('s2', 'boom'), withoutFailures('s2'), runOn('s2', 'boom')]),
    ).toEqual(new Set())
  })

  it('marks no step when the failures fall on different steps', () => {
    expect(looping([runOn('s2', 'boom'), runOn('s3', 'boom'), runOn('s2', 'boom')])).toEqual(new Set())
  })

  it('marks the step when one of its tests loops while another fails only once', () => {
    const runs = [runOn('s2', 'boom'), { step: 's2', failures: [{ test, fingerprint: fingerprintOf('boom') }, { test: 'b.test.ts > two', fingerprint: fingerprintOf('other') }] }, runOn('s2', 'boom')]
    expect(looping(runs)).toEqual(new Set(['s2']))
  })

  it('counts the streak again after a run without the failing test reset it', () => {
    expect(
      looping([runOn('s2', 'boom'), runOn('s2', 'boom'), withoutFailures('s2'), runOn('s2', 'boom'), runOn('s2', 'boom'), runOn('s2', 'boom')]),
    ).toEqual(new Set(['s2']))
  })

  // F1 of the S22 barrier: a run counts once per test, whatever entries it carries.
  it('marks no step when two runs each carry the same failing test twice', () => {
    const duplicated = (): FactRun => ({
      step: 's2',
      failures: [
        { test, fingerprint: fingerprintOf('boom') },
        { test, fingerprint: fingerprintOf('boom') },
      ],
    })
    expect(looping([duplicated(), duplicated()])).toEqual(new Set())
  })

  // An ambiguous run is a run in which the same test failed twice with different messages, the last
  // entry being either of them: whatever entry a wrong implementation keeps, the streak must not hold.
  const ambiguousRun = (last: string): FactRun => ({
    step: 's2',
    failures: [
      { test, fingerprint: fingerprintOf(last === 'boom' ? 'a different boom' : 'boom') },
      { test, fingerprint: fingerprintOf(last) },
    ],
  })

  it.each(['boom', 'a different boom'])(
    'marks no step when an ambiguous run sits between two identical failing runs, last %s',
    (last) => {
      expect(looping([runOn('s2', 'boom'), ambiguousRun(last), runOn('s2', 'boom')])).toEqual(new Set())
    },
  )

  it.each(['boom', 'a different boom'])(
    'does not let an ambiguous run extend a streak, last %s',
    (last) => {
      expect(looping([runOn('s2', 'boom'), runOn('s2', 'boom'), ambiguousRun(last)])).toEqual(new Set())
    },
  )

  it('counts a run whose duplicate entries agree as one run, so two runs are no loop', () => {
    const duplicated = (): FactRun => ({
      step: 's2',
      failures: [
        { test, fingerprint: fingerprintOf('boom') },
        { test, fingerprint: fingerprintOf('boom') },
      ],
    })
    expect(looping([duplicated(), duplicated(), runOn('s2', 'boom')])).toEqual(new Set(['s2']))
    expect(looping([duplicated(), duplicated()])).toEqual(new Set())
  })

  it('marks no step for no runs', () => {
    expect(looping([])).toEqual(new Set())
  })
})

// A line as the capture writes it: a vitest line of 2 of 3 passed, optionally carrying failures.
const lineOf = (step: string, failures?: readonly { readonly test: string; readonly fingerprint: string }[]): string =>
  JSON.stringify({
    at: '2026-11-23T12:00:00.000Z',
    tool: 'vitest',
    step,
    attachment: 'only-step',
    role: null,
    roleFrom: null,
    passed: 2,
    total: 3,
    failedSuites: 1,
    ...(failures === undefined ? {} : { failures }),
  })

describe('runsOf', () => {
  it('reads a verified-facts line with failures into one run of its step', () => {
    const failures = [{ test, fingerprint: fingerprintOf('boom') }]
    expect(runsOf([{ step: 's2', text: lineOf('s2', failures) }])).toEqual([{ step: 's2', failures }])
  })

  it('reads a line without failures into a run with none', () => {
    expect(runsOf([{ step: 's2', text: lineOf('s2') }])).toEqual([{ step: 's2', failures: [] }])
  })

  it('skips a line that is not a valid verified-facts entry', () => {
    expect(runsOf([{ step: 's2', text: 'not json' }, { step: 's2', text: lineOf('s2') }])).toEqual([{ step: 's2', failures: [] }])
  })

  it('skips a line whose step differs from its entry', () => {
    expect(runsOf([{ step: 's2', text: lineOf('s3') }])).toEqual([])
  })
})