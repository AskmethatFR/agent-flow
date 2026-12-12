import { describe, expect, it } from 'vitest'
import { digestOf } from './digest'
import { lostBaseOf, scopeRecordOf, scopeTamperOf, wideningOf } from './scope-record'

const base = 'a1b2c3d'.padEnd(40, '0')
const later = 'e4f5a6b'.padEnd(40, '0')

const scopeText = (...paths: string[]): string => `${JSON.stringify({ issue: '#225', paths }, null, 2)}\n`

const run = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  at: '2026-12-10T10:00:00.000Z',
  invoker: 'pm',
  base,
  target: 'origin/main',
  scope: scopeText('core/src/drift/**'),
  ...fields,
})

const runsOf = (...runs: Record<string, unknown>[]): string => runs.map((line) => `${JSON.stringify(line)}\n`).join('')

const notARun = (location: number, field: string | null, message: string) => ({
  record: null,
  errors: [{ file: 'scope-runs', location, field, message }],
})

describe('scopeRecordOf', () => {
  it('reads the recorded base, the target ref and the scope entries of a single run', () => {
    expect(scopeRecordOf(runsOf(run()))).toEqual({
      record: { base, target: 'origin/main', paths: ['core/src/drift/**'], scope: scopeText('core/src/drift/**'), widening: [] },
      errors: [],
    })
  })

  it('keeps the first run as the recorded base and takes the target and scope of the last run', () => {
    const text = runsOf(
      run(),
      run({ base: later, target: 'origin/release/1.2', scope: scopeText('core/**', 'package.json'), invoker: 'main' }),
    )
    expect(scopeRecordOf(text)).toEqual({
      // Both entries of the later run are new to the first run's scope, so they wait for approval (S9).
      record: {
        base,
        target: 'origin/release/1.2',
        paths: [],
        scope: scopeText('core/**', 'package.json'),
        // Each offer's subject names the issue and the line of the run that offered it (the D4 ruling).
        widening: [
          { entry: 'core/**', subject: JSON.stringify(['#225', 2, 'core/**']) },
          { entry: 'package.json', subject: JSON.stringify(['#225', 2, 'package.json']) },
        ],
      },
      errors: [],
    })
  })

  it('accepts a SHA-256 object name as the base', () => {
    const sha256 = 'f'.repeat(64)
    expect(scopeRecordOf(runsOf(run({ base: sha256 }))).record?.base).toBe(sha256)
  })

  it('holds no record and no error while no run is recorded', () => {
    expect(scopeRecordOf({ unavailable: 'missing' })).toEqual({ record: null, errors: [] })
    expect(scopeRecordOf('')).toEqual({ record: null, errors: [] })
  })

  it.each(['unreadable', 'too-large'] as const)('gives one error and no record when the record is %s', (unavailable) => {
    expect(scopeRecordOf({ unavailable })).toEqual({
      record: null,
      errors: [
        {
          file: 'scope-runs',
          location: null,
          field: null,
          message: unavailable === 'unreadable' ? 'cannot be read' : 'exceeds 1048576 characters',
        },
      ],
    })
  })

  it('trusts no line once one line is not a scope run', () => {
    expect(scopeRecordOf(`${runsOf(run())}not json\n`)).toEqual(notARun(2, null, 'is not valid JSON'))
  })

  it.each([
    ['an abbreviated base', { base: 'a1b2c3d' }, 'base'],
    ['an upper-case base', { base: base.toUpperCase() }, 'base'],
    ['a base with an option before it', { base: `-${base.slice(1)}` }, 'base'],
    ['a base of 41 digits', { base: `${base}0` }, 'base'],
    ['a base of 65 digits', { base: `${'f'.repeat(64)}0` }, 'base'],
  ])('refuses %s', (_case, fields, field) => {
    expect(scopeRecordOf(runsOf(run(fields))).record).toBeNull()
    expect(scopeRecordOf(runsOf(run(fields))).errors).toMatchObject([{ file: 'scope-runs', location: 1, field }])
  })

  it.each([
    ['a local branch', 'main'],
    ['another remote', 'upstream/main'],
    ['an option', '--output=x'],
    ['a parent segment', 'origin/a..b'],
    ['a lock name', 'origin/main.lock'],
    ['a trailing slash', 'origin/main/'],
    ['a leading dot', 'origin/.main'],
    ['a space', 'origin/ma in'],
    ['a line feed after the name', 'origin/main\n'],
    ['nothing after the remote', 'origin/'],
  ])('refuses a target ref naming %s', (_case, target) => {
    const read = scopeRecordOf(runsOf(run({ target })))
    expect(read.record).toBeNull()
    expect(read.errors).toMatchObject([{ file: 'scope-runs', location: 1, field: 'target' }])
  })

  it.each([
    ['a scope that is not JSON', { scope: 'not json' }, 'scope', 'is not a valid scope.json'],
    ['a scope whose entry is absolute', { scope: scopeText('/etc/**') }, 'scope', 'is not a valid scope.json'],
    ['an invoker the host never marks', { invoker: 'dev-a' }, 'invoker', 'must be one of pm, main'],
    ['a time that is not text', { at: 1 }, 'at', 'must be string'],
    ['a scope that is not text', { scope: { paths: [] } }, 'scope', 'must be string'],
    ['a field no run has', { extra: 1 }, 'extra', 'is not allowed'],
  ])('refuses %s', (_case, fields, field, message) => {
    const read = scopeRecordOf(runsOf(run(fields)))
    expect(read.record).toBeNull()
    expect(read.errors).toMatchObject([{ file: 'scope-runs', location: 1, field, message }])
  })

  it.each(['at', 'invoker', 'base', 'target', 'scope'])('refuses a run with no %s', (field) => {
    const { [field]: _dropped, ...rest } = run()
    const read = scopeRecordOf(runsOf(rest))
    expect(read.record).toBeNull()
    expect(read.errors).toHaveLength(1)
  })
})

// S9, S10, S17: an entry a later run adds stays out of the scope in force until the host's answer record approves it.
describe('scopeRecordOf with later runs', () => {
  const runOf = (...paths: string[]) => run({ scope: scopeText(...paths) })
  const issueRunOf = (issue: string, ...paths: string[]) => run({ scope: `${JSON.stringify({ issue, paths }, null, 2)}\n` })
  // The id the panel answers: the one widening item the runs list now.
  const offeredIdOf = (runs: string): string => {
    const [item, ...others] = wideningOf(scopeRecordOf(runs).record)
    expect(others).toEqual([])
    return `drift:widening:${digestOf(item?.subject as string)}`
  }
  const answerTo = (id: string, answer: string): string =>
    `${JSON.stringify({ id, at: '2026-12-10T11:00:00Z', answer })}\n`
  const offered = runsOf(runOf('core/**'), runOf('core/**', 'daemon/**'))
  const inForce = (runs: string, answers?: string) => {
    const { record } = scopeRecordOf(runs, answers)
    return { paths: record?.paths, widening: record?.widening.map(({ entry }) => entry) }
  }

  it('keeps an entry a later run adds out of scope and lists it as a widening', () => {
    expect(inForce(runsOf(runOf('core/**'), runOf('core/**', 'daemon/**')))).toEqual({
      paths: ['core/**'],
      widening: ['daemon/**'],
    })
  })

  it('takes a narrowing run as is, with no widening', () => {
    expect(inForce(runsOf(runOf('core/**', 'daemon/**'), runOf('core/**')))).toEqual({ paths: ['core/**'], widening: [] })
  })

  it('brings an entry into scope once the answer record approves its widening', () => {
    expect(inForce(offered, answerTo(offeredIdOf(offered), 'Approve'))).toEqual({
      paths: ['core/**', 'daemon/**'],
      widening: [],
    })
  })

  it.each([
    ['a Reject answer', () => answerTo(offeredIdOf(offered), 'Reject')],
    ['an approval of another entry', () => answerTo(offeredIdOf(runsOf(runOf('core/**'), runOf('core/**', 'web/**'))), 'Approve')],
    ['an answer record that is not a run of answers', () => 'not json\n'],
  ])('widens nothing on %s', (_case, answers) => {
    expect(inForce(offered, answers())).toEqual({ paths: ['core/**'], widening: ['daemon/**'] })
  })

  // The D4 ruling: an approval answers one offer; a run that drops the entry ends it, and adding it back is a new offer.
  it('asks for a fresh approval of an approved entry a run dropped and a later run adds back', () => {
    const runs = runsOf(runOf('core/**'), runOf('core/**', 'daemon/**'), runOf('core/**'), runOf('core/**', 'daemon/**'))
    expect(inForce(runs, answerTo(offeredIdOf(offered), 'Approve'))).toEqual({ paths: ['core/**'], widening: ['daemon/**'] })
  })

  it('does not carry an approval over to the runs of another issue', () => {
    const otherIssue = runsOf(issueRunOf('#300', 'core/**'), issueRunOf('#300', 'core/**', 'daemon/**'))
    expect(inForce(otherIssue, answerTo(offeredIdOf(offered), 'Approve'))).toEqual({
      paths: ['core/**'],
      widening: ['daemon/**'],
    })
  })

  // A run for another issue starts over: nothing in force under the first issue carries into it without approval.
  it('carries no entry in force across a run that names another issue', () => {
    const runs = `${offered}${runsOf(issueRunOf('#300', 'core/**', 'daemon/**'))}`
    expect(inForce(runs, answerTo(offeredIdOf(offered), 'Approve'))).toEqual({
      paths: [],
      widening: ['core/**', 'daemon/**'],
    })
  })

  // A rejected offer stays rejected: every run that repeats the entry keeps the offer's id, which the record answered.
  it('keeps the id of an offer through every later run that repeats its entry', () => {
    const repeated = runsOf(runOf('core/**'), runOf('core/**', 'daemon/**'), runOf('core/**', 'daemon/**'))
    expect(offeredIdOf(repeated)).toBe(offeredIdOf(offered))
  })

  it('keeps each pending offer its own subject when a later run repeats several', () => {
    const twoOffers = runsOf(runOf('core/**'), runOf('core/**', 'daemon/**', 'web/**'))
    const repeated = `${twoOffers}${runsOf(runOf('core/**', 'daemon/**', 'web/**'))}`
    expect(scopeRecordOf(repeated).record?.widening).toEqual(scopeRecordOf(twoOffers).record?.widening)
  })

  it.each(['unreadable', 'too-large', 'missing'] as const)('widens nothing when the answer record is %s', (unavailable) => {
    const { record } = scopeRecordOf(runsOf(runOf('core/**'), runOf('core/**', 'daemon/**')), { unavailable })
    expect(record?.paths).toEqual(['core/**'])
  })

  it('keeps an unapproved entry out through every later run that repeats it', () => {
    const runs = runsOf(runOf('core/**'), runOf('core/**', 'daemon/**'), runOf('core/**', 'daemon/**', 'web/**'))
    expect(inForce(runs)).toEqual({ paths: ['core/**'], widening: ['daemon/**', 'web/**'] })
  })

  it('asks again for an entry a run dropped and a later run adds back', () => {
    const runs = runsOf(runOf('core/**', 'daemon/**'), runOf('core/**'), runOf('core/**', 'daemon/**'))
    expect(inForce(runs)).toEqual({ paths: ['core/**'], widening: ['daemon/**'] })
  })
})

describe('wideningOf', () => {
  it('lists one issue-level Approve or Reject item per entry waiting for approval', () => {
    const { record } = scopeRecordOf(runsOf(run(), run({ scope: scopeText('core/src/drift/**', 'daemon/**') })))
    expect(wideningOf(record)).toEqual([
      { kind: 'widening', subject: JSON.stringify(['#225', 2, 'daemon/**']), location: null, step: null, text: 'daemon/**' },
    ])
  })

  it('lists nothing when no scope is recorded', () => {
    expect(wideningOf(null)).toEqual([])
  })
})

describe('scopeTamperOf', () => {
  const recorded = {
    base,
    target: 'origin/main',
    paths: ['core/src/drift/**'],
    scope: scopeText('core/src/drift/**'),
    widening: [],
  }
  const edited = scopeText('core/src/drift/**', 'daemon/**')

  it('lists one Acknowledge-only item when the worktree copy differs from the recorded text', () => {
    expect(scopeTamperOf(recorded, edited)).toEqual([
      {
        kind: 'scope_tamper',
        subject: `scope.json ${digestOf(edited)}`,
        location: null,
        step: null,
        text: 'scope.json',
        options: ['Acknowledge'],
      },
    ])
  })

  it('gives another subject to another edit, so acknowledging one does not hide the next', () => {
    const [first] = scopeTamperOf(recorded, edited)
    const [second] = scopeTamperOf(recorded, scopeText('core/src/drift/**', 'web/**'))
    expect(first?.subject).not.toBe(second?.subject)
  })

  it.each(['unreadable', 'too-large'] as const)('lists one item with a fixed subject when scope.json is %s', (unavailable) => {
    const [item, ...others] = scopeTamperOf(recorded, { unavailable })
    expect(others).toEqual([])
    expect(item).toEqual({
      kind: 'scope_tamper',
      subject: 'scope.json unavailable',
      location: null,
      step: null,
      text: 'scope.json',
      options: ['Acknowledge'],
    })
  })

  it('gives the fixed subject to a copy that was not valid UTF-8, whose bytes the decoder replaced with U+FFFD', () => {
    const [first] = scopeTamperOf(recorded, `${recorded.scope}\uFFFD`)
    const [second] = scopeTamperOf(recorded, `${recorded.scope}\uFFFD\uFFFD`)
    expect(first?.subject).toBe('scope.json unavailable')
    expect(second?.subject).toBe('scope.json unavailable')
  })

  it.each([
    ['the worktree copy equals the recorded text', recorded, recorded.scope],
    ['no scope.json is in the worktree', recorded, { unavailable: 'missing' } as const],
    ['no scope is recorded', null, edited],
  ])('lists nothing when %s', (_case, record, file) => {
    expect(scopeTamperOf(record, file)).toEqual([])
  })
})

describe('lostBaseOf', () => {
  const recorded = { base, target: 'origin/main', paths: ['core/src/drift/**'], scope: scopeText('core/src/drift/**'), widening: [] }

  it('lists one issue-level Acknowledge item saying changes outside the scope are not listed, its subject the recorded base', () => {
    expect(lostBaseOf(recorded)).toEqual([
      {
        kind: 'lost_base',
        subject: `base ${base}`,
        location: null,
        step: null,
        text: 'The recorded base is no longer an ancestor of HEAD: changes outside the scope are not listed',
        options: ['Acknowledge'],
      },
    ])
  })

  it('lists nothing when no scope is recorded', () => {
    expect(lostBaseOf(null)).toEqual([])
  })
})
