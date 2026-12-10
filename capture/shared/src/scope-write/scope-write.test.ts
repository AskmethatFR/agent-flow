import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bindIssue } from '../plan-seed'
import { hostStateFolder, issueBindingFile } from '../shared/host-state'
import { refusalFor } from '../shared/confinement'
import { createInvokerMarker, createScopeWriter, invokerMarkFile, scopeRunsFile } from './scope-write'
import type { ScopeWriterIo } from './scope-write'

let root: string
let worktree: string
let scopePath: string
let reads: [string, string][]

const touchesBody = '## Touches\n- `core/src/drift/**`\n- `features/phase-5/drift-approval.feature` (new)\n'

const ghReplyOf = (body: string): string => JSON.stringify({ number: 42, body })

const head = 'a1b2c3d'.padEnd(40, '0')
const later = 'e4f5a6b'.padEnd(40, '0')
const runAt = new Date(Date.UTC(2026, 11, 10, 9, 30))

const realIo: Omit<ScopeWriterIo, 'readIssue'> = {
  openSync: fs.openSync,
  readSync: fs.readSync,
  writeSync: fs.writeSync,
  fsyncSync: fs.fsyncSync,
  closeSync: fs.closeSync,
  renameSync: fs.renameSync,
  unlinkSync: fs.unlinkSync,
  fstatSync: fs.fstatSync,
  lstatSync: fs.lstatSync,
  temporaryName: randomUUID,
  readHead: () => `${head}\n`,
  readPullRequest: () => JSON.stringify({ baseRefName: 'main' }),
  readRepository: () => JSON.stringify({ defaultBranchRef: { name: 'trunk' } }),
  now: () => runAt,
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

const hostFile = (name: string): string => join(hostStateFolder(root, worktree, refusalFor('test')) as string, name)

const bindingFile = (): string => hostFile(issueBindingFile)

// What the Claude Code hook leaves before an allowed run: the invoker it observed, marked ageMs before the run.
const markAs = (invoker: string, ageMs = 0): void => {
  writeFileSync(hostFile(invokerMarkFile), invoker)
  const markedAt = new Date(runAt.getTime() - ageMs)
  fs.utimesSync(hostFile(invokerMarkFile), markedAt, markedAt)
}

const runsOf = (): unknown[] =>
  readFileSync(hostFile(scopeRunsFile), 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line))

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
  markAs('pm')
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

  // #224 (scope-writer/S5, S9): each run is recorded in host state before scope.json is replaced.
  it('records the run in host state: the time, the invoker the hook marked, the base, the target ref and the scope', () => {
    bindIssue(root, worktree, '42')

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual({ accepted: true })
    expect(runsOf()).toEqual([
      {
        at: '2026-12-10T09:30:00.000Z',
        invoker: 'pm',
        base: head,
        target: 'origin/main',
        scope: readFileSync(scopePath, 'utf8'),
      },
    ])
  })

  it('records the invoker "main" the hook marked for the main session', () => {
    bindIssue(root, worktree, '42')
    markAs('main')

    writerWith(() => ghReplyOf(touchesBody))(root, worktree)

    expect(runsOf()).toMatchObject([{ invoker: 'main' }])
  })

  it('consumes the mark: one mark, one run', () => {
    bindIssue(root, worktree, '42')

    writerWith(() => ghReplyOf(touchesBody))(root, worktree)

    expect(fs.existsSync(hostFile(invokerMarkFile))).toBe(false)
    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('scope-invoker', 'is missing'))
  })

  it('consumes the mark of a refused run too', () => {
    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('issue-binding', 'is missing'))
    expect(fs.existsSync(hostFile(invokerMarkFile))).toBe(false)
  })

  it('refuses without a mark, never reads an issue and records nothing', () => {
    bindIssue(root, worktree, '42')
    rmSync(hostFile(invokerMarkFile))

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('scope-invoker', 'is missing'))
    expect(reads).toEqual([])
    expect(fs.existsSync(hostFile(scopeRunsFile))).toBe(false)
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  it.each(['dev-mid', 'agentic-team:pm', 'pm\n', ' main', 'PM', ''])('refuses the mark %j, which names no invoker', (mark) => {
    bindIssue(root, worktree, '42')
    markAs(mark)

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('scope-invoker', 'is not an invoker'))
    expect(reads).toEqual([])
    expect(fs.existsSync(hostFile(invokerMarkFile))).toBe(false)
  })

  // #224 S-F1: a mark the hook left for a call that never ran the writer (a grep, a denied call) expires.
  it('accepts a mark made 30 seconds before the run', () => {
    bindIssue(root, worktree, '42')
    markAs('main', 30_000)

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual({ accepted: true })
    expect(runsOf()).toMatchObject([{ invoker: 'main' }])
  })

  it('refuses a mark made more than 30 seconds before the run, consumes it and reads no issue', () => {
    bindIssue(root, worktree, '42')
    markAs('pm', 31_000)

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('scope-invoker', 'is stale'))
    expect(reads).toEqual([])
    expect(fs.existsSync(hostFile(invokerMarkFile))).toBe(false)
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  // #208 security F1: a mark from the future is no mark of this run; 2 seconds of clock skew are allowed.
  it('accepts a mark made 2 seconds after the run clock', () => {
    bindIssue(root, worktree, '42')
    markAs('main', -2_000)

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual({ accepted: true })
  })

  it.each([-3_000, -60_000])('refuses a mark made %i ms before the run, from the future, and consumes it', (age) => {
    bindIssue(root, worktree, '42')
    markAs('main', age)

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(refused('scope-invoker', 'is stale'))
    expect(reads).toEqual([])
    expect(fs.existsSync(hostFile(invokerMarkFile))).toBe(false)
  })

  it('creates the run record readable by its owner only', () => {
    bindIssue(root, worktree, '42')

    writerWith(() => ghReplyOf(touchesBody))(root, worktree)

    expect(fs.statSync(hostFile(scopeRunsFile)).mode & 0o777).toBe(0o600)
  })

  it('refuses when the mark cannot be removed, before any read', () => {
    bindIssue(root, worktree, '42')
    const unlinkSync = () => {
      throw new Error('EACCES')
    }

    expect(writerWith(() => ghReplyOf(touchesBody), { unlinkSync })(root, worktree)).toEqual(
      refused('scope-invoker', 'cannot be removed'),
    )
    expect(reads).toEqual([])
  })

  it('keeps the first recorded base on a later run and records the later target ref', () => {
    bindIssue(root, worktree, '42')
    writerWith(() => ghReplyOf(touchesBody))(root, worktree)
    markAs('pm')

    writerWith(() => ghReplyOf('## Touches\n- `new.ts`'), {
      readHead: () => `${later}\n`,
      readPullRequest: () => JSON.stringify({ baseRefName: 'release/1.2' }),
    })(root, worktree)

    expect(runsOf()).toMatchObject([
      { base: head, target: 'origin/main' },
      { base: head, target: 'origin/release/1.2', scope: readFileSync(scopePath, 'utf8') },
    ])
  })

  it.each(['not json\n', 'null\n', '{"base":"a1b2c3d"}\n', `{"base":"${head}x"}\n`, `{"base":42}\n`, `{"base":["${head}"]}\n`, '\n'])(
    'refuses a run record whose first line %j is not a scope run and writes nothing',
    (first) => {
      bindIssue(root, worktree, '42')
      writeFileSync(hostFile(scopeRunsFile), first)

      expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(
        refused('scope-runs.jsonl', 'holds a line that is not a scope run'),
      )
      expect(readFileSync(hostFile(scopeRunsFile), 'utf8')).toBe(first)
      expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
    },
  )

  it('reads the recorded base from the first line only', () => {
    bindIssue(root, worktree, '42')
    writeFileSync(hostFile(scopeRunsFile), `${JSON.stringify({ base: later })}\nnot json\n`)

    writerWith(() => ghReplyOf(touchesBody))(root, worktree)

    expect(JSON.parse(readFileSync(hostFile(scopeRunsFile), 'utf8').split('\n')[2] as string)).toMatchObject({ base: later })
  })

  it('refuses a run record that is a folder and writes nothing', () => {
    bindIssue(root, worktree, '42')
    mkdirSync(hostFile(scopeRunsFile))

    expect(writerWith(() => ghReplyOf(touchesBody))(root, worktree)).toEqual(
      refused('scope-runs.jsonl', 'must be a regular file, not a link'),
    )
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  it('refuses when the run cannot be recorded and leaves scope.json as it was', () => {
    bindIssue(root, worktree, '42')
    const fstatSync = () => {
      throw new Error('EIO')
    }

    expect(writerWith(() => ghReplyOf(touchesBody), { fstatSync })(root, worktree)).toEqual(
      refused('scope-runs.jsonl', 'cannot be written'),
    )
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  it('reads HEAD in the worktree, and accepts a SHA-256 object name', () => {
    bindIssue(root, worktree, '42')
    const cwds: string[] = []
    const sha256 = 'f'.repeat(64)

    writerWith(() => ghReplyOf(touchesBody), {
      readHead: (cwd) => {
        cwds.push(cwd)
        return `${sha256}\n`
      },
    })(root, worktree)

    expect(cwds).toEqual([worktree])
    expect(runsOf()).toMatchObject([{ base: sha256 }])
  })

  it.each<[string, () => string]>([
    ['git fails', () => { throw new Error('fatal: not a git repository') }],
    ['an abbreviated name', () => 'a1b2c3d\n'],
    ['39 digits', () => `${'a'.repeat(39)}\n`],
    ['41 digits', () => `${'a'.repeat(41)}\n`],
    ['63 digits', () => `${'a'.repeat(63)}\n`],
    ['65 digits', () => `${'a'.repeat(65)}\n`],
    ['upper case', () => `${'A'.repeat(40)}\n`],
    ['a leading space', () => ` ${head}\n`],
    ['a ref name', () => 'refs/heads/main\n'],
  ])('refuses when %s for HEAD and writes nothing', (_case, readHead) => {
    bindIssue(root, worktree, '42')

    expect(writerWith(() => ghReplyOf(touchesBody), { readHead })(root, worktree)).toEqual(refused('HEAD', 'cannot be read'))
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
    expect(fs.existsSync(hostFile(scopeRunsFile))).toBe(false)
  })

  it('reads the pull request and the repository in the worktree', () => {
    bindIssue(root, worktree, '42')
    const cwds: string[] = []

    writerWith(() => ghReplyOf(touchesBody), {
      readPullRequest: (cwd) => {
        cwds.push(`pr ${cwd}`)
        throw new Error('no pull requests found')
      },
      readRepository: (cwd) => {
        cwds.push(`repo ${cwd}`)
        return JSON.stringify({ defaultBranchRef: { name: 'trunk' } })
      },
    })(root, worktree)

    expect(cwds).toEqual([`pr ${worktree}`, `repo ${worktree}`])
  })

  // The open point of #224: before a pull request exists, its base is the branch a new one would target.
  it.each<[string, () => string]>([
    ['no pull request exists', () => { throw new Error('no pull requests found for branch') }],
    ['gh prints no JSON', () => 'not json'],
    ['gh prints null', () => 'null'],
    ['the base is not text', () => JSON.stringify({ baseRefName: 42 })],
    ['the base is empty', () => JSON.stringify({ baseRefName: '' })],
  ])('targets the default branch when %s', (_case, readPullRequest) => {
    bindIssue(root, worktree, '42')

    expect(writerWith(() => ghReplyOf(touchesBody), { readPullRequest })(root, worktree)).toEqual({ accepted: true })
    expect(runsOf()).toMatchObject([{ target: 'origin/trunk' }])
  })

  // #208 F4: a base name the filter refuses is refused, never replaced by the default branch.
  it.each(['ma in', 'main:x', 'a..b', '.x', '-x', '/x', 'x/', 'x.lock', 'main..x', 'feature/x.lock', 'main\n'])(
    'refuses the pull request base %j the branch filter refuses, never reads the repository and writes nothing',
    (baseRefName) => {
      bindIssue(root, worktree, '42')
      const readRepository = (): string => {
        throw new Error('read')
      }

      expect(
        writerWith(() => ghReplyOf(touchesBody), { readPullRequest: () => JSON.stringify({ baseRefName }), readRepository })(
          root,
          worktree,
        ),
      ).toEqual(refused('target ref', 'names a branch the filter refuses'))
      expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
      expect(fs.existsSync(hostFile(scopeRunsFile))).toBe(false)
    },
  )

  it('refuses a default branch name the filter refuses', () => {
    bindIssue(root, worktree, '42')

    expect(
      writerWith(() => ghReplyOf(touchesBody), {
        readPullRequest: () => JSON.stringify({ baseRefName: '' }),
        readRepository: () => JSON.stringify({ defaultBranchRef: { name: 'x..y' } }),
      })(root, worktree),
    ).toEqual(refused('target ref', 'names a branch the filter refuses'))
  })

  it('never reads the repository when the pull request names its base', () => {
    bindIssue(root, worktree, '42')
    const readRepository = (): string => {
      throw new Error('read')
    }

    expect(writerWith(() => ghReplyOf(touchesBody), { readRepository })(root, worktree)).toEqual({ accepted: true })
  })

  it.each<[string, () => string]>([
    ['gh fails', () => { throw new Error('gh: not found') }],
    ['gh prints no JSON', () => 'not json'],
    ['gh prints null', () => 'null'],
    ['the default branch is missing', () => JSON.stringify({})],
    ['the default branch is null', () => JSON.stringify({ defaultBranchRef: null })],
    ['the name is not text', () => JSON.stringify({ defaultBranchRef: { name: 42 } })],
    ['the name is empty', () => JSON.stringify({ defaultBranchRef: { name: '' } })],
  ])('refuses when no pull request exists and %s for the default branch', (_case, readRepository) => {
    bindIssue(root, worktree, '42')
    const readPullRequest = (): string => {
      throw new Error('no pull requests found')
    }

    expect(writerWith(() => ghReplyOf(touchesBody), { readPullRequest, readRepository })(root, worktree)).toEqual(
      refused('target ref', 'cannot be read'),
    )
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual([])
  })

  it.each(['main', 'release/1.2', 'feat_x-1.0', 't9/224-run-record', 'x', 'a.b', 'x.locks', 'x.lock/y'])('keeps the branch name %j as the gh reply gives it', (name) => {
    bindIssue(root, worktree, '42')

    writerWith(() => ghReplyOf(touchesBody), { readPullRequest: () => JSON.stringify({ baseRefName: name }) })(root, worktree)

    expect(runsOf()).toMatchObject([{ target: `origin/${name}` }])
  })
})

describe('markInvoker', () => {
  const markInvoker = createInvokerMarker(realIo)

  it('writes the invoker the hook observed in the host state of the worktree, readable by its owner only', () => {
    rmSync(hostFile(invokerMarkFile))

    expect(markInvoker(root, worktree, 'main')).toEqual({ accepted: true })
    expect(readFileSync(hostFile(invokerMarkFile), 'utf8')).toBe('main')
    expect(fs.statSync(hostFile(invokerMarkFile)).mode & 0o777).toBe(0o600)
  })

  it('replaces an earlier mark', () => {
    expect(markInvoker(root, worktree, 'main')).toEqual({ accepted: true })
    expect(readFileSync(hostFile(invokerMarkFile), 'utf8')).toBe('main')
  })

  it('keys the mark by the worktree realpath', () => {
    fs.symlinkSync(worktree, join(root, 'link'))

    markInvoker(root, join(root, 'link'), 'main')

    expect(readFileSync(hostFile(invokerMarkFile), 'utf8')).toBe('main')
  })

  it.each(['', 'relative/tree'])('refuses the worktree %j that is no absolute path', (tree) => {
    expect(markInvoker(root, tree, 'pm')).toEqual(
      refused('scope-invoker', 'worktree must be an absolute path without . or .. segments'),
    )
  })

  it('refuses a home that is not absolute', () => {
    expect(markInvoker('home', worktree, 'pm')).toEqual(refused('scope-invoker', 'home must be an absolute path'))
  })
})
