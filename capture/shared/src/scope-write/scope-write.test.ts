import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bindIssue } from '../plan-seed'
import { hostStateFolder, issueBindingFile } from '../shared/host-state'
import { refusalFor } from '../shared/confinement'
import { createScopeWriter } from './scope-write'
import type { ScopeWriterIo } from './scope-write'

let root: string
let worktree: string
let scopePath: string
let reads: [string, string][]

const touchesBody = '## Touches\n- `core/src/drift/**`\n- `features/phase-5/drift-approval.feature` (new)\n'

const ghReplyOf = (body: string): string => JSON.stringify({ number: 42, body })

const realIo: Omit<ScopeWriterIo, 'readIssue'> = {
  openSync: fs.openSync,
  readSync: fs.readSync,
  writeSync: fs.writeSync,
  fsyncSync: fs.fsyncSync,
  closeSync: fs.closeSync,
  renameSync: fs.renameSync,
  unlinkSync: fs.unlinkSync,
  temporaryName: randomUUID,
}

const writerWith = (reply: () => string, overrides: Partial<ScopeWriterIo> = {}) =>
  createScopeWriter({
    ...realIo,
    readIssue: (issue, cwd) => {
      reads.push([issue, cwd])
      return reply()
    },
    ...overrides,
  })

const bindingFile = (): string => {
  const folder = hostStateFolder(root, worktree, refusalFor('test'))
  return join(folder as string, issueBindingFile)
}

const refused = (file: string, message: string, location: string | null = null, field: string | null = null) => ({
  accepted: false,
  errors: [{ file, location, field, message }],
})

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'scope-write-')))
  worktree = join(root, 'worktree')
  scopePath = join(worktree, '.agent-flow', 'scope.json')
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  reads = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('writeScope', () => {
  it('writes scope.json from the Touches of the bound issue, read in the worktree', () => {
    bindIssue(root, worktree, '42')

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual({ accepted: true })
    expect(readFileSync(scopePath, 'utf8')).toBe(
      `${JSON.stringify({ issue: '#42', paths: ['core/src/drift/**', 'features/phase-5/drift-approval.feature'] }, null, 2)}\n`,
    )
    expect(reads).toEqual([['42', worktree]])
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual(['scope.json'])
  })

  it('replaces the scope.json of an earlier run', () => {
    bindIssue(root, worktree, '42')
    writeFileSync(scopePath, '{"issue":"#42","paths":["old.ts"]}')

    writerWith(() => ghReplyOf('## Touches\n- `new.ts`'))(root, worktree)

    expect(JSON.parse(readFileSync(scopePath, 'utf8')).paths).toEqual(['new.ts'])
  })

  it('accepts the largest issue number the scope contract allows, nine digits', () => {
    writeFileSync(bindingFile(), '123456789')

    writerWith(() => ghReplyOf(touchesBody))(root, worktree)

    expect(reads).toEqual([['123456789', worktree]])
  })

  it('refuses without an issue binding and never reads an issue', () => {
    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('issue-binding', 'is missing'))
    expect(reads).toEqual([])
  })

  it.each(['042', '0', '42x', 'x42', '1234567890', '12345678901', '-1', '', '4\n2'])(
    'refuses the binding %j that is not an issue number and never reads an issue',
    (binding) => {
      writeFileSync(bindingFile(), binding)

      expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(
        refused('issue-binding', 'is not an issue number'),
      )
      expect(reads).toEqual([])
    },
  )

  it.each<[string, () => string]>([
    ['gh fails', () => { throw new Error('gh: not found') }],
    ['gh prints no JSON', () => 'not json'],
    ['gh prints null', () => 'null'],
    ['the body is not text', () => JSON.stringify({ body: 42 })],
  ])('refuses when %s and writes nothing', (_case, reply) => {
    bindIssue(root, worktree, '42')

    expect(writerWith(reply)(root, worktree)).toEqual(refused('issue', 'cannot be read'))
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  it('refuses an entry the scope contract refuses and writes nothing', () => {
    bindIssue(root, worktree, '42')

    expect(writerWith(() => ghReplyOf('## Touches\n- `/etc/passwd`'))(root, worktree)).toEqual(
      refused('scope.json', 'must be relative to the repository root', 'paths[0]', 'paths'),
    )
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  it.each<[string, string, string]>([
    ['no Touches section', '## Goal\n- `a.ts`\n', 'has no Touches section'],
    ['a Touches bullet that is not a backticked path', '## Touches\n- `a.ts`\n- plugin manifest\n', 'has a Touches entry that is not a backticked path'],
  ])('refuses an issue with %s, keeps the scope.json of an earlier run and names no issue text', (_case, body, message) => {
    bindIssue(root, worktree, '42')
    writeFileSync(scopePath, '{"issue":"#42","paths":["old.ts"]}')

    expect(writerWith(() => ghReplyOf(body))(root, worktree)).toEqual(refused('issue', message))
    expect(readFileSync(scopePath, 'utf8')).toBe('{"issue":"#42","paths":["old.ts"]}')
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual(['scope.json'])
  })

  it('refuses a worktree whose .agent-flow is missing', () => {
    rmSync(join(worktree, '.agent-flow'), { recursive: true })

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(
      refused('scope.json', '.agent-flow is missing'),
    )
  })

  it('refuses a home that is not absolute', () => {
    expect(writerWith(() => ghReplyOf(touchesBody))('home', worktree)).toEqual(
      refused('scope.json', 'home must be an absolute path'),
    )
  })

  it('refuses when scope.json cannot be written and leaves no temporary file', () => {
    bindIssue(root, worktree, '42')
    const renameSync = () => {
      throw new Error('EIO')
    }

    expect(writerWith(() => ghReplyOf(touchesBody), { renameSync })(root, worktree)).toEqual(
      refused('scope.json', 'cannot be written'),
    )
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })
})
