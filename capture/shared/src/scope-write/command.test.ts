import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { bindIssue } from '../plan-seed'
import { runScopeCommand } from './command'
import { markInvoker } from './index'

const usage = 'usage: agent-flow-scope <worktree>\n'

let root: string
let worktree: string
let bin: string
let out: string[]
let errors: string[]

// A gh double that answers only the fixed calls agent-flow-scope makes in the worktree: the issue body, and the base
// branch of the pull request (prBase) or, when there is no pull request, the repository's default branch.
const fakeGh = (body: string, prBase: string | null = 'release/1.2'): void => {
  writeFileSync(join(root, 'issue.json'), JSON.stringify({ body }))
  const pr = prBase === null ? 'exit 1' : `echo '${JSON.stringify({ baseRefName: prBase })}'`
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh\n[ "$(pwd -P)" = '${worktree}' ] || exit 64\ncase "$*" in\n` +
      `"issue view 42 --json body") cat '${join(root, 'issue.json')}' ;;\n` +
      `"pr view --json baseRefName") ${pr} ;;\n` +
      `"repo view --json defaultBranchRef") echo '{"defaultBranchRef":{"name":"trunk"}}' ;;\n` +
      '*) exit 64 ;;\nesac\n',
  )
  chmodSync(join(bin, 'gh'), 0o755)
}

const git = (...args: string[]): string =>
  String(
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
      cwd: worktree,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    }).stdout,
  ).trim()

const runsOf = (): unknown[] =>
  readFileSync(
    join(root, '.local/state/agent-flow/worktrees', createHash('sha256').update(worktree).digest('hex'), 'scope-runs.jsonl'),
    'utf8',
  )
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))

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
  git('init', '-q', '-b', 'work')
  git('commit', '-q', '--allow-empty', '-m', 'base')
  markInvoker(root, worktree, 'pm')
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

  it('records the run with the HEAD git reads and the base branch of the pull request gh reads', () => {
    expect(run(worktree)).toBe(0)
    expect(runsOf()).toMatchObject([{ invoker: 'pm', base: git('rev-parse', 'HEAD'), target: 'origin/release/1.2' }])
  })

  it('targets the default branch gh reads when no pull request exists', () => {
    fakeGh('## Touches\n- `core/src/drift/**`\n', null)

    expect(run(worktree)).toBe(0)
    expect(runsOf()).toMatchObject([{ target: 'origin/trunk' }])
  })

  it('refuses a worktree that is no git repository', () => {
    rmSync(join(worktree, '.git'), { recursive: true })

    expect(run(worktree)).toBe(1)
    expect(errors).toEqual([`${JSON.stringify({ errors: [{ file: 'HEAD', location: null, field: null, message: 'cannot be read' }] })}\n`])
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
