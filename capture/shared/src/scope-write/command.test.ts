import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindIssue } from '../plan-seed/plan-seed'
import { runScopeCommand } from './command'

const usage = 'usage: agent-flow-scope <worktree>\n'

let root: string
let worktree: string
let bin: string
let out: string[]
let errors: string[]

// A gh double that answers only `gh issue view 42 --json body` run in the worktree, as agent-flow-scope runs it.
const fakeGh = (body: string): void => {
  writeFileSync(join(root, 'issue.json'), JSON.stringify({ body }))
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh\n[ "$*" = "issue view 42 --json body" ] && [ "$(pwd -P)" = '${worktree}' ] || exit 64\ncat '${join(root, 'issue.json')}'\n`,
  )
  chmodSync(join(bin, 'gh'), 0o755)
}

const pathWithGh = (): string => `${bin}${delimiter}${process.env.PATH ?? ''}`

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'scope-command-')))
  worktree = join(root, 'worktree')
  bin = join(root, 'bin')
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  mkdirSync(bin)
  out = []
  errors = []
  bindIssue(root, worktree, '42')
  fakeGh('## Touches\n- `core/src/drift/**`\n')
  vi.stubEnv('PATH', pathWithGh())
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

const run = (...args: string[]): number =>
  runScopeCommand(args, root, (text) => out.push(text), (text) => errors.push(text))

describe('runScopeCommand', () => {
  it('writes scope.json from the issue gh reads in the worktree and replies "written"', () => {
    expect(run(worktree)).toBe(0)
    expect(out).toEqual(['written\n'])
    expect(errors).toEqual([])
    expect(JSON.parse(readFileSync(join(worktree, '.agent-flow', 'scope.json'), 'utf8'))).toEqual({
      issue: '#42',
      paths: ['core/src/drift/**'],
    })
  })

  it.each<[string, string[]]>([
    ['no argument', []],
    ['an issue number beside the worktree', ['/tmp', '42']],
  ])('prints the usage and exits 2 with %s', (_name, args) => {
    expect(run(...args)).toBe(2)
    expect(errors).toEqual([usage])
    expect(out).toEqual([])
  })

  it('reports a gh failure as one JSON line and exits 1', () => {
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\nexit 1\n')

    expect(run(worktree)).toBe(1)
    expect(out).toEqual([])
    expect(errors).toEqual([
      `${JSON.stringify({ errors: [{ file: 'issue', location: null, field: null, message: 'cannot be read' }] })}\n`,
    ])
  })
})

describe('agent-flow-scope launcher', { timeout: 20_000 }, () => {
  const launcher = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'agent-flow-scope.mjs')

  it('writes the scope under the HOME it runs with and prints "written"', () => {
    const result = spawnSync(process.execPath, [launcher, worktree], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, HOME: root, PATH: pathWithGh() },
    })

    expect(result.stderr).toBe('')
    expect(result.stdout).toBe('written\n')
    expect(result.status).toBe(0)
  })
})
