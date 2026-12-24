import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ExecFile, ExecFileOptions } from './ci-status'
import { resolveOnPath } from './ci-status'
import { createGitBranchRunner } from './git-branch'

type Call = { readonly file: string; readonly args: readonly string[]; readonly options: ExecFileOptions }

type Outcome = { readonly error: (Error & { code?: unknown }) | null; readonly stdout: string }

const recording = (outcome: Outcome): { exec: ExecFile; calls: Call[] } => {
  const calls: Call[] = []
  const exec: ExecFile = (file, args, options, callback) => {
    calls.push({ file, args, options })
    callback(outcome.error, outcome.stdout)
    return undefined
  }
  return { exec, calls }
}

const failure = (code: unknown): Error & { code?: unknown } =>
  Object.assign(new Error('boom /secret/path'), { code })

const git = '/opt/bin/git'

describe('createGitBranchRunner', () => {
  it('reads the checked-out branch with fixed arguments from the worktree and a minimal environment', async () => {
    const { exec, calls } = recording({ error: null, stdout: 'feat/magic-link\n' })
    const env = {
      PATH: ['', '.', 'relative/bin', '/usr/bin', '/bin'].join(delimiter),
      HOME: '/home/agent',
      GIT_DIR: '/elsewhere/.git',
    }
    const branch = await createGitBranchRunner(exec, git, env)('/work/tree')

    expect(branch).toBe('feat/magic-link')
    expect(calls).toEqual([
      {
        file: git,
        args: ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'symbolic-ref', '--short', 'HEAD'],
        options: {
          cwd: '/work/tree',
          timeout: 10_000,
          maxBuffer: 1_048_576,
          encoding: 'utf8',
          env: { PATH: '/usr/bin:/bin', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
        },
      },
    ])
  })

  it('strips one line ending and reads a name without one as it is', async () => {
    const plain = recording({ error: null, stdout: 'main' })
    expect(await createGitBranchRunner(plain.exec, git)('/work/tree')).toBe('main')
    const crlf = recording({ error: null, stdout: 'feat/a\r\n' })
    expect(await createGitBranchRunner(crlf.exec, git)('/work/tree')).toBe('feat/a')
  })

  it.each([
    ['empty output', ''],
    ['only a newline', '\n'],
  ])('returns null when git gives %s', async (_label, stdout) => {
    const { exec } = recording({ error: null, stdout })
    expect(await createGitBranchRunner(exec, git)('/work/tree')).toBeNull()
  })

  it('returns null without running git when git is not installed', async () => {
    const { exec, calls } = recording({ error: null, stdout: 'main' })
    expect(await createGitBranchRunner(exec, null)('/work/tree')).toBeNull()
    expect(calls).toEqual([])
  })

  it.each([
    ['the checkout is detached', failure(1)],
    ['git is missing', failure('ENOENT')],
    ['git times out', failure('ETIMEDOUT')],
    ['git fails', failure(128)],
  ])('returns null when git fails: %s', async (_label, error) => {
    const { exec } = recording({ error, stdout: 'feature/echoed\n' })
    expect(await createGitBranchRunner(exec, git)('/work/tree')).toBeNull()
  })

  it('returns null when the runner throws synchronously', async () => {
    const throwing: ExecFile = () => {
      throw new Error('boom /secret/path')
    }
    expect(await createGitBranchRunner(throwing, git)('/work/tree')).toBeNull()
  })
})

describe('createGitBranchRunner with git on disk', () => {
  let root: string
  let worktree: string

  const run = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-c', 'user.name=Agent Flow', '-c', 'user.email=agent-flow@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      { cwd: worktree, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } },
    ).trim()

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'git-branch-')))
    worktree = join(root, 'worktree')
    mkdirSync(worktree)
    run('init', '-q', '-b', 'feat/magic-link')
    run('commit', '-q', '--allow-empty', '-m', 'base')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('reads the branch name of a real checkout and null once the checkout is detached', async () => {
    const runner = createGitBranchRunner(execFile, resolveOnPath(process.env, 'git'), process.env)
    expect(await runner(worktree)).toBe('feat/magic-link')
    run('checkout', '-q', '--detach', 'HEAD')
    expect(await runner(worktree)).toBeNull()
  })
})
