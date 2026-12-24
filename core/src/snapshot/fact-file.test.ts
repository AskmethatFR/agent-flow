import { describe, expect, it } from 'vitest'
import { digestOf } from '../drift'
import { buildSnapshot, factEntriesOf } from './index'
import { readMutationReport } from './mutation-report'
import { readTestReport } from './test-report'

const now = new Date('2026-11-23T12:00:00Z')

const planOf = (...ids: string[]): string =>
  JSON.stringify({
    issue: '#112',
    title: 'Verified facts',
    steps: ids.map((id) => ({
      id,
      title: 'Build',
      role: 'dev-a',
      status: 'todo',
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    })),
  })

const factLine = (overlay: Record<string, unknown> = {}): string =>
  JSON.stringify({
    at: '2026-11-23T12:00:00.000Z',
    tool: 'vitest',
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    passed: 5,
    total: 5,
    failedSuites: 0,
    ...overlay,
  })

const strykerLine = (detected: number, surviving: number): string =>
  JSON.stringify({
    at: '2026-11-23T12:00:00.000Z',
    tool: 'stryker',
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    detected,
    surviving,
  })

const unattachedLine = (): string =>
  factLine({ step: null, attachment: 'unattached', role: null, roleFrom: null })

const noRecord = { unavailable: 'missing' } as const

// Every line of the file is also in the host record, as the hook writes it (S17).
const recordedEntriesOf = (file: string) => factEntriesOf(file, file)

const factsOf = (verifiedFacts: readonly { step: string; text: string }[], ...ids: string[]) =>
  buildSnapshot({ plan: planOf(...ids), verifiedFacts: { entries: verifiedFacts, unattached: [], errors: [] } }, now)

describe('factEntriesOf', () => {
  it('keeps the attached lines as step and text, in file order', () => {
    const first = factLine()
    const second = factLine({ step: 's2', tool: 'cucumber-js' })
    const file = `${first}\n${unattachedLine()}\n${second}\n`
    expect(recordedEntriesOf(file)).toEqual({
      entries: [
        { step: 's1', text: first },
        { step: 's2', text: second },
      ],
      unattached: [unattachedLine()],
      errors: [],
    })
  })

  it('keeps the unattached lines exactly as written, in file order', () => {
    const first = `${unattachedLine()} `
    const second = factLine({ step: null, attachment: 'unattached', role: null, roleFrom: null, tool: 'cucumber-js' })
    const file = `${first}\n${factLine()}\n${second}\n`
    expect(recordedEntriesOf(file).unattached).toEqual([first, second])
  })

  it('gives no entry and no error for a missing file', () => {
    expect(factEntriesOf({ unavailable: 'missing' }, noRecord)).toEqual({ entries: [], unattached: [], errors: [] })
  })

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', 'exceeds 1048576 characters'],
  ] as const)('gives one verified-facts.jsonl error and no entry for a %s file', (unavailable, message) => {
    expect(factEntriesOf({ unavailable }, noRecord)).toEqual({
      entries: [],
      unattached: [],
      errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message }],
    })
  })

  it('keeps the contract error of a malformed line next to the entries of the valid ones', () => {
    const valid = factLine()
    expect(recordedEntriesOf(`not json\n${valid}\n`)).toEqual({
      entries: [{ step: 's1', text: valid }],
      unattached: [],
      errors: [{ file: 'verified-facts.jsonl', location: 1, field: null, message: 'is not valid JSON' }],
    })
  })
})

describe('factEntriesOf against the host record', () => {
  const unconfirmed = (location: number) => ({
    file: 'verified-facts.jsonl',
    location,
    field: null,
    message: 'is not confirmed by the capture host',
  })

  it('keeps only the lines the record holds, and gives each other line one error at its line', () => {
    const captured = factLine()
    const forged = factLine({ passed: 7, total: 7 })
    const forgedUnattached = unattachedLine()
    expect(factEntriesOf(`${captured}\n${forged}\n${forgedUnattached}\n`, `${captured}\n`)).toEqual({
      entries: [{ step: 's1', text: captured }],
      unattached: [],
      errors: [unconfirmed(2), unconfirmed(3)],
    })
  })

  it('confirms a line the record holds after a leading separator', () => {
    const captured = factLine()
    expect(factEntriesOf(`${captured}\n`, `\n${captured}\n`)).toEqual({
      entries: [{ step: 's1', text: captured }],
      unattached: [],
      errors: [],
    })
  })

  it.each([
    ['the same line with a trailing space', (line: string) => `${line} \n`],
    ['the line inside a longer one', (line: string) => `x${line}\n`],
    ['two lines that join into the line', (line: string) => `${line.slice(0, 10)}\n${line.slice(10)}\n`],
  ])('does not confirm a line when the record holds only %s', (_name, recordOf) => {
    const captured = factLine()
    expect(factEntriesOf(`${captured}\n`, recordOf(captured)).errors).toEqual([unconfirmed(1)])
  })

  it('shows two equal lines when the record holds both copies', () => {
    const captured = factLine()
    expect(factEntriesOf(`${captured}\n${captured}\n`, `${captured}\n${captured}\n`)).toEqual({
      entries: [
        { step: 's1', text: captured },
        { step: 's1', text: captured },
      ],
      unattached: [],
      errors: [],
    })
  })

  it('confirms one equal line per record copy, in file order, and gives the later one the error', () => {
    const captured = factLine()
    expect(factEntriesOf(`${captured}\n${captured}\n`, `${captured}\n`)).toEqual({
      entries: [{ step: 's1', text: captured }],
      unattached: [],
      errors: [unconfirmed(2)],
    })
  })

  it('gives no error when the record holds more copies than the file', () => {
    const captured = factLine()
    expect(factEntriesOf(`${captured}\n`, `${captured}\n${captured}\n`)).toEqual({
      entries: [{ step: 's1', text: captured }],
      unattached: [],
      errors: [],
    })
  })

  it('puts the errors of the contract before those of the unconfirmed lines', () => {
    expect(factEntriesOf(`${factLine()}\nnot json\n`, '').errors).toEqual([
      { file: 'verified-facts.jsonl', location: 2, field: null, message: 'is not valid JSON' },
      unconfirmed(1),
    ])
  })

  it('confirms nothing and adds no other error when the record is missing', () => {
    expect(factEntriesOf(`${factLine()}\n${unattachedLine()}\n`, noRecord)).toEqual({
      entries: [],
      unattached: [],
      errors: [unconfirmed(1), unconfirmed(2)],
    })
  })

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', 'exceeds 1048576 characters'],
  ] as const)('confirms nothing and adds one record error when the record is %s', (unavailable, message) => {
    expect(factEntriesOf(`${factLine()}\n`, { unavailable })).toEqual({
      entries: [],
      unattached: [],
      errors: [{ file: 'verified-facts-record', location: null, field: null, message }, unconfirmed(1)],
    })
  })

  it('adds no record error when the fact file itself is missing', () => {
    expect(factEntriesOf(noRecord, { unavailable: 'unreadable' }).errors).toEqual([])
  })

  it('shows the first 100 unconfirmed lines and one bound error past them', () => {
    const lines = Array.from({ length: 101 }, (_, index) => factLine({ passed: index, total: 101 }))
    const { errors } = factEntriesOf(`${lines.join('\n')}\n`, noRecord)
    expect(errors).toHaveLength(101)
    expect(errors[99]).toEqual(unconfirmed(100))
    expect(errors[100]).toEqual({
      file: 'verified-facts.jsonl',
      location: null,
      field: null,
      message: 'too many errors, only the first 100 are shown',
    })
  })
})

describe('the fact of an entry against the fact of its report', () => {
  const range = (length: number): number[] => Array.from({ length }, (_, index) => index)

  const vitestReport = (total: number, passed: number, failedSuites: number): string =>
    JSON.stringify({ numTotalTests: total, numPassedTests: passed, numFailedTestSuites: failedSuites })

  const cucumberReport = (passed: number, total: number): string =>
    JSON.stringify([
      {
        elements: range(total).map((index) => ({
          steps: [{ result: { status: index < passed ? 'passed' : 'failed' } }],
        })),
      },
    ])

  const strykerReport = (detected: number, surviving: number): string =>
    JSON.stringify({
      schemaVersion: '1.0',
      files: {
        'src/a.ts': {
          mutants: [
            ...range(detected).map(() => ({ status: 'Killed' })),
            ...range(surviving).map(() => ({ status: 'Survived' })),
          ],
        },
      },
    })

  // The line the capture writer makes: the counts core's own readers extract, plus the attachment fields.
  const lineOfReport = (kind: 'test' | 'mutation', text: string): string => {
    const result = kind === 'test' ? readTestReport(text) : readMutationReport(text)
    if (!result.accepted) throw new Error(`the report was refused: ${result.message}`)
    const { source, ...counts } = result.report
    return factLine({ tool: source, passed: undefined, total: undefined, failedSuites: undefined, ...counts })
  }

  const reports: { name: string; kind: 'test' | 'mutation'; text: string }[] = [
    ...range(6).flatMap((total) =>
      range(total + 1).flatMap((passed) =>
        range(3).map((failedSuites) => ({
          name: `vitest ${passed} of ${total}, ${failedSuites} failed suites`,
          kind: 'test' as const,
          text: vitestReport(total, passed, failedSuites),
        })),
      ),
    ),
    ...range(5).flatMap((total) =>
      range(total + 1).map((passed) => ({
        name: `cucumber-js ${passed} of ${total}`,
        kind: 'test' as const,
        text: cucumberReport(passed, total),
      })),
    ),
    ...range(12).flatMap((detected) =>
      range(12)
        .filter((surviving) => detected + surviving > 0)
        .map((surviving) => ({
          name: `stryker ${detected} detected, ${surviving} surviving`,
          kind: 'mutation' as const,
          text: strykerReport(detected, surviving),
        })),
    ),
  ]

  it('gives the entry of a line the fact its report gives, over every report of the grid', () => {
    const mismatches = reports.flatMap(({ name, kind, text }) => {
      const fromReport = buildSnapshot(
        { plan: planOf('s1'), [kind === 'test' ? 'testReports' : 'mutationReports']: [{ step: 's1', text }] },
        now,
      )
      const { entries, errors } = recordedEntriesOf(`${lineOfReport(kind, text)}\n`)
      const fromLine = factsOf(entries, 's1')
      // A report holds no run time, so the line's fact is the report's fact plus its age (#381).
      const expected = fromReport.steps[0]?.facts.map((fact) => ({ ...fact, age: 'just now' }))
      const same =
        fromReport.steps[0]?.facts.length === 1 &&
        errors.length === 0 &&
        fromLine.errors.length === 0 &&
        JSON.stringify(fromLine.steps[0]?.facts) === JSON.stringify(expected)
      return same ? [] : [name]
    })
    expect(reports).toHaveLength(63 + 15 + 143)
    expect(mismatches).toEqual([])
  })
})

describe('buildSnapshot verified-facts entries', () => {
  it('gives a step the fact of its vitest line', () => {
    const snapshot = factsOf([{ step: 's1', text: factLine() }], 's1')
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '5 of 5 passed', age: 'just now' },
    ])
    expect(snapshot.errors).toEqual([])
  })

  it('accepts a valid line followed by a trailing newline', () => {
    const snapshot = factsOf([{ step: 's1', text: `${factLine()}\n` }], 's1')
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'vitest', label: '5 of 5 passed', age: 'just now' },
    ])
    expect(snapshot.errors).toEqual([])
  })

  it('gives a stryker line the fact of its mutation score', () => {
    const snapshot = factsOf([{ step: 's1', text: strykerLine(9, 2) }], 's1')
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'stryker', label: '81.81% mutation score, 2 surviving', age: 'just now' },
    ])
    expect(snapshot.errors).toEqual([])
  })

  it('gives a cucumber-js line the source cucumber-js', () => {
    const text = factLine({ tool: 'cucumber-js', passed: 3, total: 4 })
    const snapshot = factsOf([{ step: 's1', text }], 's1')
    expect(snapshot.steps[0]?.facts).toEqual([
      { origin: 'verified', source: 'cucumber-js', label: '3 of 4 passed', age: 'just now' },
    ])
  })

  it('build_snapshot_gives_scenarios_for_cucumber_line', () => {
    const text = factLine({ tool: 'cucumber-js', passed: 3, total: 5 })
    const snapshot = factsOf([{ step: 's1', text }], 's1')
    expect(snapshot).toMatchObject({ scenarios: { green: 3, total: 5 } })
  })

  it('build_snapshot_takes_last_cucumber_line_in_file_order', () => {
    const first = factLine({ tool: 'cucumber-js', passed: 3, total: 5 })
    const later = factLine({ tool: 'cucumber-js', passed: 4, total: 5 })
    const snapshot = factsOf([
      { step: 's1', text: first },
      { step: 's1', text: later },
    ], 's1')
    expect(snapshot.scenarios).toEqual({ green: 4, total: 5 })
  })

  it('build_snapshot_ignores_vitest_line_for_scenarios', () => {
    const text = factLine({ tool: 'vitest', passed: 3, total: 5 })
    const snapshot = factsOf([{ step: 's1', text }], 's1')
    expect(snapshot.scenarios).toBeUndefined()
  })

  it('build_snapshot_has_no_scenarios_without_fact_or_plan', () => {
    const text = factLine({ tool: 'cucumber-js', passed: 3, total: 5 })
    const withoutPlan = buildSnapshot(
      { plan: { unavailable: 'missing' }, verifiedFacts: recordedEntriesOf(`${text}\n`) },
      now,
    )
    expect(factsOf([], 's1').scenarios).toBeUndefined()
    expect(withoutPlan.scenarios).toBeUndefined()
  })

  it('build_snapshot_ignores_cucumber_line_on_unknown_step', () => {
    const text = factLine({ tool: 'cucumber-js', step: 'ghost', passed: 3, total: 5 })
    const snapshot = factsOf([{ step: 'ghost', text }], 's1')
    expect(snapshot.scenarios).toBeUndefined()
  })

  it('marks a run that passed every test but failed a suite', () => {
    const text = factLine({ failedSuites: 2 })
    const snapshot = factsOf([{ step: 's1', text }], 's1')
    expect(snapshot.steps[0]?.facts[0]?.label).toBe('5 of 5 passed, run failed')
  })

  it('gives no entry and no error for an unattached line', () => {
    const { entries, errors } = recordedEntriesOf(`${unattachedLine()}\n`)
    const snapshot = factsOf(entries, 's1')
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect([...errors, ...snapshot.errors]).toEqual([])
  })

  it('gives no entry and no error for a missing file', () => {
    const { entries } = factEntriesOf({ unavailable: 'missing' }, noRecord)
    const snapshot = factsOf(entries, 's1')
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect(snapshot.errors).toEqual([])
  })

  it('gives each step the fact of its own line', () => {
    const { entries } = recordedEntriesOf(`${factLine()}\n${factLine({ step: 's2', passed: 1, total: 2 })}\n`)
    const snapshot = factsOf(entries, 's1', 's2')
    expect(snapshot.steps.map((step) => step.facts.map((fact) => fact.label))).toEqual([
      ['5 of 5 passed'],
      ['1 of 2 passed'],
    ])
  })

  it.each([
    ['text that is not JSON', 'not a line'],
    ['an empty text', ''],
    ['a JSON text that is not a fact', '{"tool":"vitest"}'],
    ['two valid lines', `${factLine()}\n${factLine()}`],
    ['a valid line then a line that is not JSON', `${factLine()}\nnot json`],
    ['a stryker line with no mutant', strykerLine(0, 0)],
  ])('refuses %s without throwing', (_name, text) => {
    const snapshot = factsOf([{ step: 's1', text }], 's1')
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect(snapshot.errors).toEqual([
      { file: 'verified-fact', location: 1, field: null, message: 'is not a verified-facts.jsonl line' },
    ])
  })

  it('numbers an error by the position of its entry, from 1', () => {
    const snapshot = factsOf(
      [
        { step: 's1', text: factLine() },
        { step: 's1', text: 'not a line' },
      ],
      's1',
    )
    expect(snapshot.errors).toEqual([
      { file: 'verified-fact', location: 2, field: null, message: 'is not a verified-facts.jsonl line' },
    ])
  })

  it('reports an entry whose step is not in the plan without echoing the id', () => {
    const snapshot = factsOf([{ step: 'ghost', text: factLine({ step: 'ghost' }) }], 's1')
    expect(snapshot.steps[0]?.facts).toEqual([])
    expect(snapshot.errors).toEqual([
      { file: 'verified-fact', location: 1, field: 'step', message: 'is not a step of plan.json' },
    ])
  })

  it('puts the verified-fact errors after those of verified-facts.jsonl and before CI', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        verifiedFacts: { entries: [{ step: 'ghost', text: factLine() }], unattached: [], errors: [] },
        mutationReports: [{ step: 'ghost', text: '{}' }],
        ciStatus: 'not json',
      },
      now,
    )
    expect(snapshot.errors.map((error) => error.file)).toEqual(['mutation-report', 'verified-fact', 'ci-status'])
  })

  it('puts the verified-facts.jsonl errors after those of mutation-report and before verified-fact, ci-status and agent-state', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        verifiedFacts: {
          entries: [{ step: 'ghost', text: factLine() }],
          unattached: [],
          errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message: 'cannot be read' }],
        },
        mutationReports: [{ step: 'ghost', text: '{}' }],
        ciStatus: 'not json',
      },
      now,
      { unavailable: 'host-error' },
    )
    expect(snapshot.errors.map((error) => error.file)).toEqual([
      'mutation-report',
      'verified-facts.jsonl',
      'verified-fact',
      'ci-status',
      'agent-state',
    ])
  })

  it('keeps the steps and the other facts when the fact file cannot be read', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        testReports: [
          {
            step: 's1',
            text: JSON.stringify({ numTotalTests: 2, numPassedTests: 2, numFailedTestSuites: 0 }),
          },
        ],
        verifiedFacts: factEntriesOf({ unavailable: 'unreadable' }, noRecord),
      },
      now,
    )
    expect(snapshot.steps.map((step) => step.facts.map((fact) => fact.label))).toEqual([['2 of 2 passed']])
    expect(snapshot.errors).toEqual([
      { file: 'verified-facts.jsonl', location: null, field: null, message: 'cannot be read' },
    ])
  })

  it('gives a malformed line its error while the lines around it still give facts', () => {
    const file = `${factLine({ passed: 1, total: 1 })}\nnot json\n${factLine({ passed: 3, total: 3 })}\n`
    const snapshot = buildSnapshot({ plan: planOf('s1'), verifiedFacts: recordedEntriesOf(file) }, now)
    expect(snapshot.steps[0]?.facts.map((fact) => fact.label)).toEqual(['1 of 1 passed', '3 of 3 passed'])
    expect(snapshot.errors).toEqual([
      { file: 'verified-facts.jsonl', location: 2, field: null, message: 'is not valid JSON' },
    ])
  })

  it('reads the last 200 entries and adds one bound error for 201', () => {
    const file = Array.from({ length: 201 }, (_, index) => factLine({ passed: index, total: 300 })).join('\n')
    const snapshot = buildSnapshot({ plan: planOf('s1'), verifiedFacts: recordedEntriesOf(file) }, now)
    const labels = snapshot.steps[0]?.facts.map((fact) => fact.label)
    expect(labels).toHaveLength(50)
    expect(labels?.at(-1)).toBe('200 of 300 passed')
    expect(snapshot.steps[0]?.omittedFacts).toBe(150)
    expect(snapshot.errors).toEqual([
      {
        file: 'verified-fact',
        location: null,
        field: null,
        message: 'too many reports, only the last 200 are read',
      },
    ])
  })

  it('adds no fact-file error when the plan is unusable', () => {
    const snapshot = buildSnapshot({ plan: 'not json', verifiedFacts: factEntriesOf({ unavailable: 'unreadable' }, noRecord) }, now)
    expect(snapshot.steps).toEqual([])
    expect(snapshot.errors.map((error) => error.file)).toEqual(['plan.json'])
  })

  it.each([
    ['an unattached line', unattachedLine()],
    ['a line of another step', factLine({ step: 's2' })],
  ])('refuses an entry of s1 whose text is %s', (_name, text) => {
    const snapshot = factsOf([{ step: 's1', text }], 's1', 's2')
    expect(snapshot.steps.map((step) => step.facts)).toEqual([[], []])
    expect(snapshot.errors).toEqual([
      { file: 'verified-fact', location: 1, field: null, message: 'is not a verified-facts.jsonl line' },
    ])
  })

  it('lists the facts of a step as declared, test, mutation, then file entries', () => {
    const snapshot = buildSnapshot(
      {
        plan: planOf('s1'),
        testReports: [
          {
            step: 's1',
            text: JSON.stringify({ numTotalTests: 2, numPassedTests: 2, numFailedTestSuites: 0 }),
          },
        ],
        verifiedFacts: { entries: [{ step: 's1', text: factLine() }], unattached: [], errors: [] },
      },
      now,
    )
    expect(snapshot.steps[0]?.facts.map((fact) => fact.label)).toEqual(['2 of 2 passed', '5 of 5 passed'])
  })

  it('marks the step of an attached entry as having run a tool, and only that step', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1', 's2'), verifiedFacts: recordedEntriesOf(`${factLine()}\n`) }, now)
    expect(snapshot.steps.map((step) => step.ranTool)).toEqual([true, false])
  })

  it('gives an unattached line of the file its issue-level fact, through factEntriesOf', () => {
    const verifiedFacts = recordedEntriesOf(`${unattachedLine()}\n${factLine()}\n`)
    const snapshot = buildSnapshot(
      { plan: planOf('s1'), verifiedFacts, unattachedEntries: verifiedFacts.unattached },
      now,
    )
    expect(snapshot.unattachedFacts).toEqual([{ origin: 'verified', source: 'vitest', label: '5 of 5 passed' }])
    expect(snapshot.steps[0]?.facts.map((fact) => fact.label)).toEqual(['5 of 5 passed'])
    expect(snapshot.errors).toEqual([])
  })
})

describe('buildSnapshot, the age of a verified fact (#381)', () => {
  const factsAt = (text: string, at: Date) =>
    buildSnapshot({ plan: planOf('s1'), verifiedFacts: recordedEntriesOf(`${text}\n`) }, at).steps[0]?.facts

  it('ages_a_confirmed_vitest_line_by_its_run_time', () => {
    expect(factsAt(factLine({ at: '2026-11-23T11:58:00.000Z', passed: 3 }), now)).toEqual([
      { origin: 'verified', source: 'vitest', label: '3 of 5 passed', age: '2 min ago' },
    ])
  })

  it('ages_a_stryker_line_by_its_run_time', () => {
    const line = strykerLine(8, 2).replace('T12:00:00.000Z', 'T11:55:00.000Z')
    expect(factsAt(line, now)).toEqual([
      { origin: 'verified', source: 'stryker', label: '80.00% mutation score, 2 surviving', age: '5 min ago' },
    ])
  })

  it.each([
    ['0 seconds', '2026-11-23T12:00:00.000Z', 'just now'],
    ['59 seconds', '2026-11-23T11:59:01.000Z', 'just now'],
    ['60 seconds', '2026-11-23T11:59:00.000Z', '1 min ago'],
  ])('words_a_run_under_one_minute_just_now_and_one_minute_as_1_min_ago: %s', (_name, at, age) => {
    expect(factsAt(factLine({ at }), now)?.[0]?.age).toBe(age)
  })

  it.each([
    ['59 minutes', '2026-11-23T11:01:00.000Z', '59 min ago'],
    ['60 minutes', '2026-11-23T11:00:00.000Z', '1 h ago'],
    ['23 hours', '2026-11-22T13:00:00.000Z', '23 h ago'],
  ])('words_an_age_from_60_minutes_in_whole_hours: %s', (_name, at, age) => {
    expect(factsAt(factLine({ at }), now)?.[0]?.age).toBe(age)
  })

  it('words_an_age_from_24_hours_in_whole_days', () => {
    expect(factsAt(factLine({ at: '2026-11-22T12:00:00.000Z' }), now)?.[0]?.age).toBe('1 d ago')
  })

  it('words_a_run_time_after_now_just_now', () => {
    expect(factsAt(factLine({ at: '2026-11-23T12:10:00.000Z' }), now)?.[0]?.age).toBe('just now')
  })

  it('gives_a_declared_fact_no_age', () => {
    const decisions = JSON.stringify({
      at: '2026-11-23T11:58:00.000Z',
      step: 's1',
      role: 'dev-a',
      kind: 'decision',
      title: 'scenario 4 is almost done',
      why: 'three of four pass',
      confidence: 'high',
    })
    const facts = buildSnapshot({ plan: planOf('s1'), decisions }, now).steps[0]?.facts
    expect(facts).toStrictEqual([{ origin: 'declared', source: 'decisions.jsonl', label: 'scenario 4 is almost done' }])
  })

  it.each([
    ['a day the month does not have', '2026-02-30T11:58:00.000Z', now],
    ['an invalid now', '2026-11-23T11:58:00.000Z', new Date(Number.NaN)],
  ])('gives_no_age_to_an_impossible_run_time_or_an_invalid_now: %s', (_name, at, clock) => {
    expect(factsAt(factLine({ at }), clock)).toStrictEqual([{ origin: 'verified', source: 'vitest', label: '5 of 5 passed' }])
  })

  it('gives_the_older_age_in_a_later_snapshot', () => {
    const line = factLine({ at: '2026-11-23T11:58:00.000Z' })
    const later = new Date(now.getTime() + 2 * 60_000)
    expect([factsAt(line, now)?.[0]?.age, factsAt(line, later)?.[0]?.age]).toEqual(['2 min ago', '4 min ago'])
  })
})

describe('buildSnapshot error order with the fact file and unattached entries', () => {
  const agentDown = { unavailable: 'host-error' } as const

  const everyFileBroken = (plan: string) =>
    buildSnapshot(
      {
        plan,
        decisions: '{',
        testReports: [{ step: 's1', text: '{' }],
        mutationReports: [{ step: 's1', text: '{' }],
        verifiedFacts: {
          entries: [{ step: 's1', text: '{' }],
          unattached: ['{'],
          errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message: 'cannot be read' }],
        },
        unattachedEntries: ['{'],
        ciStatus: '{',
      },
      now,
      agentDown,
    )

  it('lists the errors of a usable plan from decisions to agent-state, the fact file before the unattached entries', () => {
    expect(everyFileBroken(planOf('s1')).errors.map((error) => error.file)).toEqual([
      'decisions.jsonl',
      'test-report',
      'mutation-report',
      'verified-facts.jsonl',
      'verified-fact',
      'unattached-entry',
      'ci-status',
      'agent-state',
    ])
  })

  it('lists the errors of an unusable plan as plan, unattached-entry, ci-status, agent-state, with no fact-file error', () => {
    const snapshot = everyFileBroken('{')
    expect(snapshot.errors.map((error) => error.file)).toEqual(['plan.json', 'unattached-entry', 'ci-status', 'agent-state'])
  })
})

// S22 (F2 of the feature barrier): buildSnapshot carries the loop mark from drift/loop.ts onto the
// step, and only there; the key is absent when the step does not loop.
const failingLine = (step: string, message: string): string =>
  factLine({
    step,
    passed: 2,
    total: 3,
    failedSuites: 1,
    failures: [{ test: 'core/src/drift/loop.test.ts > counts three', fingerprint: digestOf(message) }],
  })

const loopingSnapshotOf = (lines: readonly string[], ...ids: string[]) => {
  const { entries } = recordedEntriesOf(`${lines.join('\n')}\n`)
  return factsOf(entries, ...ids)
}

describe('buildSnapshot, the loop mark of a step (S22)', () => {
  it('marks the step whose test failed three confirmed runs in a row', () => {
    const snapshot = loopingSnapshotOf([failingLine('s1', 'boom'), failingLine('s1', 'boom'), failingLine('s1', 'boom')], 's1')
    expect(snapshot.steps[0]?.looping).toBe(true)
  })

  it('gives the unrelated step no looping key', () => {
    const snapshot = loopingSnapshotOf(
      [failingLine('s1', 'boom'), failingLine('s1', 'boom'), failingLine('s1', 'boom'), factLine({ step: 's2' })],
      's1',
      's2',
    )
    expect(snapshot.steps[0]?.looping).toBe(true)
    expect(snapshot.steps[1]?.id).toBe('s2')
    expect(Object.hasOwn(snapshot.steps[1] as object, 'looping')).toBe(false)
  })

  it('gives a step with a two-run streak no looping key', () => {
    const snapshot = loopingSnapshotOf([failingLine('s1', 'boom'), failingLine('s1', 'boom')], 's1')
    expect(Object.hasOwn(snapshot.steps[0] as object, 'looping')).toBe(false)
  })

  it('gives no looping key without any verified-facts entry', () => {
    const snapshot = buildSnapshot({ plan: planOf('s1') }, now)
    expect(Object.hasOwn(snapshot.steps[0] as object, 'looping')).toBe(false)
  })
})
