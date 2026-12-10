import { describe, expect, it } from 'vitest'
import { scopeRecordOf } from './scope-record'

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
      record: { base, target: 'origin/main', paths: ['core/src/drift/**'] },
      errors: [],
    })
  })

  it('keeps the first run as the recorded base and takes the target and scope of the last run', () => {
    const text = runsOf(
      run(),
      run({ base: later, target: 'origin/release/1.2', scope: scopeText('core/**', 'package.json'), invoker: 'main' }),
    )
    expect(scopeRecordOf(text)).toEqual({
      record: { base, target: 'origin/release/1.2', paths: ['core/**', 'package.json'] },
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
