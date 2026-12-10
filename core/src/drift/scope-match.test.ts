import { describe, expect, it } from 'vitest'
import { inScope, matchesEntry } from './scope-match'

describe('matchesEntry, the T5 dialect (request-scope-contracts.md)', () => {
  it.each([
    ['package.json', 'package.json'],
    ['core/package.json', 'core/package.json'],
    ['features/phase-5/*.feature', 'features/phase-5/loop-detection.feature'],
    ['features/phase-5/*.feature', 'features/phase-5/.feature'],
    ['a*', 'a'],
    ['*a*b', 'xaybzb'],
    ['*.ts', 'x.ts'],
    ['core/src/drift/**', 'core/src/drift/loop.ts'],
    ['core/src/drift/**', 'core/src/drift/deep/er/loop.ts'],
    ['core/src/drift/**', 'core/src/drift'],
    ['**/x.ts', 'x.ts'],
    ['**/x.ts', 'a/b/x.ts'],
    ['a/**/b', 'a/b'],
    ['a/**/b', 'a/x/y/b'],
    ['a/**/b/**/c', 'a/b/x/b/c'],
    ['core/**/*.test.ts', 'core/src/drift/loop.test.ts'],
    ['?[a]{b,c}!', '?[a]{b,c}!'],
  ])('%s matches %s', (entry, path) => {
    expect(matchesEntry(entry, path)).toBe(true)
  })

  it.each([
    ['package.json', 'core/package.json'],
    ['core/package.json', 'package.json'],
    ['features/phase-5/*.feature', 'features/phase-5/x/loop.feature'],
    ['features/phase-5/*.feature', 'features/phase-5/loop.feature.bak'],
    ['features/phase-5/*.feature', 'features/phase-6/loop.feature'],
    ['*a*b', 'xaybzc'],
    ['a*', 'ba'],
    ['core/src/drift/**', 'core/src/driftx/loop.ts'],
    ['core/src/drift/**', 'core/src'],
    ['**/x.ts', 'a/y.ts'],
    ['a/**/b', 'ab'],
    ['a/**/b', 'a/b/c'],
    ['a/**/b', 'x/a/b'],
    ['?', 'a'],
    ['[a]', 'a'],
    ['{a,b}', 'a'],
    ['Package.json', 'package.json'],
    ['a/b', 'a'],
    ['a', 'a/b'],
  ])('%s does not match %s', (entry, path) => {
    expect(matchesEntry(entry, path)).toBe(false)
  })
})

describe('inScope', () => {
  it('holds a path any entry matches, and no path when there is no entry', () => {
    expect(inScope(['core/**', 'package.json'], 'package.json')).toBe(true)
    expect(inScope(['core/**', 'package.json'], 'daemon/src/main.ts')).toBe(false)
    expect(inScope([], 'package.json')).toBe(false)
  })
})
