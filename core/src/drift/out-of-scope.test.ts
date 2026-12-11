import { describe, expect, it } from 'vitest'
import { MAX_CHANGED_FILES, changedPathsOf, outOfScopeChangesOf, outOfScopeOf } from './out-of-scope'

const item = (path: string) => ({ kind: 'out_of_scope', subject: path, location: null, step: null, text: path })

describe('changedPathsOf, the -z output of git', () => {
  it('splits the paths on NUL, in git order, with no empty path', () => {
    expect(changedPathsOf('b.ts\0a b.ts\0dir/c\nd.ts\0')).toEqual({ paths: ['b.ts', 'a b.ts', 'dir/c\nd.ts'], errors: [] })
  })

  it('reads no path from an empty output', () => {
    expect(changedPathsOf('')).toEqual({ paths: [], errors: [] })
  })

  it(`reads the first ${MAX_CHANGED_FILES} paths and gives one error past them, naming none`, () => {
    const paths = Array.from({ length: MAX_CHANGED_FILES + 2 }, (_, index) => `f${index}`)
    expect(changedPathsOf(`${paths.join('\0')}\0`)).toEqual({
      paths: paths.slice(0, MAX_CHANGED_FILES),
      errors: [
        {
          file: 'git-changes',
          location: null,
          field: null,
          message: `lists more than ${MAX_CHANGED_FILES} files, only the first ${MAX_CHANGED_FILES} are read`,
        },
      ],
    })
  })

  it(`reads exactly ${MAX_CHANGED_FILES} paths with no error`, () => {
    const paths = Array.from({ length: MAX_CHANGED_FILES }, (_, index) => `f${index}`)
    expect(changedPathsOf(`${paths.join('\0')}\0`)).toEqual({ paths, errors: [] })
  })
})

describe('outOfScopeOf', () => {
  it('lists each changed path no entry matches, in git order, as an issue-level candidate', () => {
    const changed = ['daemon/src/main.ts', 'core/src/drift/loop.ts', 'notes.md']
    expect(outOfScopeOf(changed, ['core/src/drift/**'])).toEqual([item('daemon/src/main.ts'), item('notes.md')])
  })

  it('lists nothing when every changed path is in scope', () => {
    const changed = ['core/src/drift/loop.ts', 'features/phase-5/loop-detection.feature']
    expect(outOfScopeOf(changed, ['core/src/drift/**', 'features/phase-5/*.feature'])).toEqual([])
  })

  it('lists every changed path when the scope has no entry', () => {
    expect(outOfScopeOf(['a.ts'], [])).toEqual([item('a.ts')])
  })

  describe('a lockfile (R-B)', () => {
    it.each([
      ['the root manifest', 'package.json', ['package.json', 'package-lock.json']],
      ['a workspace manifest', 'core/package.json', ['core/package.json', 'package-lock.json']],
      ['a manifest below its folder', 'web/app/package.json', ['web/app/package.json', 'web/package-lock.json']],
    ])('is exempt when %s changed in scope', (_case, entry, changed) => {
      expect(outOfScopeOf(changed, ['core/src/drift/**', entry])).toEqual([])
    })

    it('is listed when no manifest changed', () => {
      expect(outOfScopeOf(['package-lock.json'], ['core/src/drift/**'])).toEqual([item('package-lock.json')])
    })

    it('is listed with its manifest when the manifest changed out of scope', () => {
      expect(outOfScopeOf(['package.json', 'package-lock.json'], ['core/src/drift/**'])).toEqual([
        item('package.json'),
        item('package-lock.json'),
      ])
    })

    it('is listed when the scope holds a manifest that did not change', () => {
      expect(outOfScopeOf(['package-lock.json'], ['package.json'])).toEqual([item('package-lock.json')])
    })

    it.each([
      ['a manifest outside its folder', 'api/**', ['api/package.json', 'web/package-lock.json']],
      ['a file whose name ends like a manifest', 'xpackage.json', ['xpackage.json', 'package-lock.json']],
    ])('is listed when only %s changed in scope', (_case, entry, changed) => {
      expect(outOfScopeOf(changed, [entry])).toEqual([item(changed[1] as string)])
    })

    it('is only a file named package-lock.json', () => {
      const changed = ['package.json', 'other-package-lock.json']
      expect(outOfScopeOf(changed, ['package.json'])).toEqual([item('other-package-lock.json')])
    })
  })
})

describe('outOfScopeChangesOf', () => {
  const record = { base: 'a'.repeat(40), target: 'origin/main', paths: ['core/**'], scope: '', widening: [] }

  it('lists the changes outside the recorded scope, with the errors of the git output', () => {
    const many = Array.from({ length: MAX_CHANGED_FILES + 1 }, (_, index) => `core/${index}\0`).join('')
    expect(outOfScopeChangesOf(record, `daemon/a.ts\0${many}`)).toEqual({
      candidates: [item('daemon/a.ts')],
      errors: [expect.objectContaining({ file: 'git-changes', location: null })],
    })
  })

  it('lists nothing and gives no error without a record or without the git output', () => {
    expect(outOfScopeChangesOf(null, 'daemon/a.ts\0')).toEqual({ candidates: [], errors: [] })
    expect(outOfScopeChangesOf(record, undefined)).toEqual({ candidates: [], errors: [] })
  })

  it('lists the untracked paths outside the recorded scope after the tracked ones', () => {
    expect(outOfScopeChangesOf(record, 'daemon/a.ts\0', 'notes/new.md\0core/kept.ts\0')).toEqual({
      candidates: [item('daemon/a.ts'), item('notes/new.md')],
      errors: [],
    })
  })

  it(`gives one git-changes error when the untracked output lists more than ${MAX_CHANGED_FILES} files`, () => {
    const many = Array.from({ length: MAX_CHANGED_FILES + 1 }, (_, index) => `notes/f${index}\0`).join('')
    const result = outOfScopeChangesOf(record, '', many)
    expect(result.candidates).toHaveLength(MAX_CHANGED_FILES)
    expect(result.errors).toEqual([expect.objectContaining({ file: 'git-changes', location: null, field: null })])
  })

  it(`gives one git-changes error when both reads list more than ${MAX_CHANGED_FILES} files`, () => {
    const many = (prefix: string) => Array.from({ length: MAX_CHANGED_FILES + 1 }, (_, index) => `${prefix}${index}\0`).join('')
    const result = outOfScopeChangesOf(record, many('tracked/f'), many('untracked/f'))
    expect(result.errors).toHaveLength(1)
    expect(result.candidates).toHaveLength(MAX_CHANGED_FILES * 2)
  })
})
