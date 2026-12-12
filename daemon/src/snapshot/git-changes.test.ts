import { execFile, execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ExecFile, ExecFileOptions } from './ci-status'
import { resolveOnPath } from './ci-status'
import { createGitRunner, gitChangesErrorOf } from './git-changes'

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

const failure = (code: unknown, extra: object = {}): Error & { code?: unknown } =>
  Object.assign(new Error('boom /secret/path'), { code }, extra)

const git = '/opt/bin/git'
const base = 'a'.repeat(40)

describe('createGitRunner', () => {
  it('runs the resolved git three times from the worktree: the diff, the untracked read and the ancestry check of the recorded base, fixed arguments, the target as a remote-tracking ref, bounded', async () => {
    const { exec, calls } = recording({ error: null, stdout: '' })
    await createGitRunner(exec, git, { PATH: '/bin' })('/work/tree', 'origin/main', base)
    expect(calls).toEqual([
      {
        file: git,
        args: [
          '--no-optional-locks',
          '-c',
          'core.fsmonitor=false',
          'diff',
          '--name-only',
          '-z',
          '--no-ext-diff',
          '--no-textconv',
          '--no-renames',
          '--ignore-submodules=dirty',
          '--merge-base',
          'refs/remotes/origin/main',
          '--',
        ],
        options: {
          cwd: '/work/tree',
          timeout: 10_000,
          maxBuffer: 1_048_576,
          encoding: 'utf8',
          env: { PATH: '/bin', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
        },
      },
      {
        file: git,
        args: ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'ls-files', '--others', '--exclude-standard', '-z', '--', ':(exclude).agent-flow'],
        options: {
          cwd: '/work/tree',
          timeout: 10_000,
          maxBuffer: 1_048_576,
          encoding: 'utf8',
          env: { PATH: '/bin', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
        },
      },
      {
        file: git,
        args: ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'merge-base', '--is-ancestor', base, 'HEAD'],
        options: {
          cwd: '/work/tree',
          timeout: 10_000,
          maxBuffer: 1_048_576,
          encoding: 'utf8',
          env: { PATH: '/bin', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
        },
      },
    ])
  })

  it('hands git a minimal environment: only the absolute entries of PATH, none of the git variables it inherits', async () => {
    const { exec, calls } = recording({ error: null, stdout: '' })
    const env = {
      PATH: ['', '.', 'relative/bin', '/usr/bin', '/bin'].join(delimiter),
      HOME: '/home/agent',
      GIT_DIR: '/elsewhere/.git',
      GIT_CONFIG_PARAMETERS: "'diff.external'='/tmp/x'",
      GIT_NO_REPLACE_OBJECTS: '0',
      GIT_NO_LAZY_FETCH: '0',
    }
    await createGitRunner(exec, git, env)('/work/tree', 'origin/main', base)
    expect(calls[0]?.options.env).toEqual({
      PATH: ['/usr/bin', '/bin'].join(delimiter),
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_NO_LAZY_FETCH: '1',
    })
  })

  it('hands git an empty PATH when the daemon has none', async () => {
    const { exec, calls } = recording({ error: null, stdout: '' })
    await createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)
    expect(calls[0]?.options.env).toEqual({ PATH: '', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' })
  })

  it('hands back the raw stdout untouched', async () => {
    const { exec } = recording({ error: null, stdout: 'a b\0c\nd\0' })
    expect(await createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)).toEqual({
      changes: 'a b\0c\nd\0',
      untracked: 'a b\0c\nd\0',
    })
  })

  it('reports a missing git without running anything when none was resolved', async () => {
    const { exec, calls } = recording({ error: null, stdout: '' })
    expect(await createGitRunner(exec, null, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-missing' })
    expect(calls).toEqual([])
  })

  it('reports a missing git when the spawn fails with ENOENT', async () => {
    const { exec } = recording({ error: failure('ENOENT'), stdout: '' })
    expect(await createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-missing' })
  })

  it.each<[string, Outcome]>([
    ['a non-zero exit', { error: failure(128), stdout: '' }],
    ['a timeout', { error: failure(null, { killed: true, signal: 'SIGTERM' }), stdout: '' }],
    ['an output over the buffer', { error: failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER'), stdout: 'x' }],
  ])('reports a git failure on %s', async (_, outcome) => {
    const { exec } = recording(outcome)
    expect(await createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-failed' })
  })

  it('reports a git failure when execFile throws', async () => {
    const exploding: ExecFile = () => {
      throw new Error('boom')
    }
    expect(await createGitRunner(exploding, git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-failed' })
  })

  it('reports a git failure when the untracked read fails', async () => {
    const calls: Call[] = []
    const exec: ExecFile = (file, args, options, callback) => {
      calls.push({ file, args, options })
      callback(args.includes('ls-files') ? failure(128) : null, 'a\0')
    }
    expect(await createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-failed' })
    expect(calls).toHaveLength(3)
  })

  it('reports a git failure when the untracked read throws', async () => {
    const throwingUntracked: ExecFile = (_file, args, _options, callback) => {
      if (args.includes('ls-files')) throw new Error('boom')
      callback(null, 'a\0')
    }
    expect(await createGitRunner(throwingUntracked, git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-failed' })
  })

  // Design section 6: the .feature diff is read only when a tracked .feature file changed, with the whole file as
  // context, fixed prefixes and quoting whatever the repository configures, and never a path read as an option.
  it('diffs the .feature files from the same merge-base, whole files as context, once a tracked .feature file changed', async () => {
    const calls: Call[] = []
    const exec: ExecFile = (file, args, options, callback) => {
      calls.push({ file, args, options })
      callback(null, args.includes('--name-only') ? 'core/a.ts\0features/x.feature\0' : args.includes('ls-files') ? '' : 'the diff')
    }
    expect(await createGitRunner(exec, git, { PATH: '/bin' })('/work/tree', 'origin/main', base)).toEqual({
      changes: 'core/a.ts\0features/x.feature\0',
      untracked: '',
      features: 'the diff',
    })
    expect(calls).toHaveLength(4)
    expect(calls[3]).toEqual({
      file: git,
      args: [
        '--no-optional-locks',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.quotePath=false',
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--text',
        '--no-renames',
        '--ignore-submodules=dirty',
        '--no-color',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--unified=1048576',
        '--merge-base',
        'refs/remotes/origin/main',
        '--',
        '*.feature',
      ],
      options: calls[0]?.options,
    })
  })

  // Security F3: a failed .feature diff degrades the scenario check only; the changes the other reads gave stay.
  it.each<[string, Error & { code?: unknown }]>([
    ['a non-zero exit', failure(128)],
    ['a timeout', failure(null, { killed: true, signal: 'SIGTERM' })],
    ['an output over the buffer', failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER')],
  ])('keeps the changes and gives a features-only error naming no path when the .feature diff fails on %s', async (_, error) => {
    const exec: ExecFile = (file, args, options, callback) => {
      callback(args.includes('*.feature') ? error : null, args.includes('--name-only') ? 'x.feature\0' : '')
    }
    expect(await createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)).toEqual({
      changes: 'x.feature\0',
      untracked: '',
      featureError: { file: 'git-changes', location: null, field: null, message: 'the .feature diff cannot be read from git, so no changed scenario is read' },
    })
  })

  // Kept from #232 beside main's three-read version below; a merge, not a new behaviour.
  it('starts both reads at once: the second exec call is made before the first callback answers', async () => {
    const calls: Call[] = []
    const answers: ((error: (Error & { code?: unknown }) | null, stdout: string) => void)[] = []
    const exec: ExecFile = (file, args, options, callback) => {
      calls.push({ file, args, options })
      answers.push(callback)
    }
    const pending = createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)
    expect(calls).toHaveLength(3)
    answers[0]?.(null, 'tracked\0')
    answers[1]?.(null, 'untracked\0')
    answers[2]?.(null, '')
    expect(await pending).toEqual({ changes: 'tracked\0', untracked: 'untracked\0' })
  })

  // `git merge-base --is-ancestor` exits 1 when the base is not an ancestor and 128 or more when it cannot tell.
  const ancestryOutcome = (error: (Error & { code?: unknown }) | null): ExecFile => (_file, args, _options, callback) => {
    if (args.includes('--is-ancestor')) callback(error, '')
    else callback(null, 'a\0')
  }

  it('reports the recorded base lost, whatever the diffs read, when git says it is not an ancestor of HEAD', async () => {
    expect(await createGitRunner(ancestryOutcome(failure(1)), git, {})('/work/tree', 'origin/main', base)).toEqual({ baseLost: true })
  })

  it('reports the recorded base lost even when the diff fails, as it does when the rewritten branch shares no merge-base', async () => {
    const noMergeBase: ExecFile = (_file, args, _options, callback) => {
      callback(args.includes('diff') ? failure(128) : args.includes('--is-ancestor') ? failure(1) : null, '')
    }
    expect(await createGitRunner(noMergeBase, git, {})('/work/tree', 'origin/main', base)).toEqual({ baseLost: true })
  })

  it('hands back the changes when the recorded base is an ancestor', async () => {
    expect(await createGitRunner(ancestryOutcome(null), git, {})('/work/tree', 'origin/main', base)).toEqual({
      changes: 'a\0',
      untracked: 'a\0',
    })
  })

  it.each([failure(128), failure(null, { killed: true }), failure('ERR_CHILD_PROCESS_STDIO_MAXBUFFER')])(
    'reports a git failure, not a lost base, when the ancestry check fails with %o',
    async (error) => {
      expect(await createGitRunner(ancestryOutcome(error), git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-failed' })
    },
  )

  it('reports a git failure when the ancestry check throws', async () => {
    const throwing: ExecFile = (_file, args, _options, callback) => {
      if (args.includes('--is-ancestor')) throw new Error('boom')
      callback(null, 'a\0')
    }
    expect(await createGitRunner(throwing, git, {})('/work/tree', 'origin/main', base)).toEqual({ unavailable: 'git-failed' })
  })

  it('starts the three reads at once: the third exec call is made before the first callback answers', async () => {
    const calls: Call[] = []
    const answers: ((error: (Error & { code?: unknown }) | null, stdout: string) => void)[] = []
    const exec: ExecFile = (file, args, options, callback) => {
      calls.push({ file, args, options })
      answers.push(callback)
    }
    const pending = createGitRunner(exec, git, {})('/work/tree', 'origin/main', base)
    expect(calls).toHaveLength(3)
    answers[0]?.(null, 'tracked\0')
    answers[1]?.(null, 'untracked\0')
    answers[2]?.(null, '')
    expect(await pending).toEqual({ changes: 'tracked\0', untracked: 'untracked\0' })
  })
})

describe('gitChangesErrorOf', () => {
  it.each([
    ['git-missing', 'git is not installed'],
    ['git-failed', 'cannot be read from git'],
  ] as const)('gives one git-changes error for %s, naming no path', (unavailable, message) => {
    expect(gitChangesErrorOf({ unavailable })).toEqual({ file: 'git-changes', location: null, field: null, message })
  })
})

// A real repository: origin/main is a remote-tracking ref, the agent's branch merged it in, and the repository's own
// config names programs git would run on a diff.
describe('with git on disk', () => {
  let root: string
  let worktree: string
  let recordedBase: string

  const run = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-c', 'user.name=Agent Flow', '-c', 'user.email=agent-flow@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      { cwd: worktree, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } },
    ).trim()

  const write = (path: string, text: string): void => {
    mkdirSync(join(worktree, path, '..'), { recursive: true })
    writeFileSync(join(worktree, path), text)
  }

  const commitAll = (message: string): string => {
    run('add', '-A')
    run('commit', '-q', '-m', message)
    return run('rev-parse', 'HEAD')
  }

  const changes = () =>
    createGitRunner(execFile, resolveOnPath(process.env, 'git'), process.env)(worktree, 'origin/main', recordedBase)

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'git-changes-')))
    worktree = join(root, 'worktree')
    mkdirSync(worktree)
    run('init', '-q', '-b', 'work')
    write('core/a.ts', '1')
    write('daemon/main.ts', '1')
    recordedBase = commitAll('base')
    run('branch', 'main')
    run('switch', '-q', '-c', 'upstream')
    write('daemon/main.ts', '2')
    write('package.json', '{}')
    run('update-ref', 'refs/remotes/origin/main', commitAll('upstream'))
    run('switch', '-q', 'work')
    run('merge', '-q', '--no-edit', 'origin/main')
    expect(run('rev-parse', 'main')).toBe(recordedBase)
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('lists the paths changed since the merge-base of HEAD and origin/main, NUL-terminated, never the merged ones', async () => {
    write('core/a.ts', '2')
    write('core/b c.ts', '1')
    run('add', 'core/b c.ts')
    expect(await changes()).toEqual({ changes: 'core/a.ts\0core/b c.ts\0', untracked: '' })
  })

  it('reports the recorded base lost once a history rewrite left it out of HEAD, and failed when git cannot find it', async () => {
    run('switch', '-q', '--orphan', 'rewritten')
    run('commit', '-q', '--allow-empty', '-m', 'rewritten')
    expect(await changes()).toEqual({ baseLost: true })
    expect(await createGitRunner(execFile, resolveOnPath(process.env, 'git'), process.env)(worktree, 'origin/main', 'f'.repeat(40))).toEqual({
      unavailable: 'git-failed',
    })
  })

  it('lists the untracked files that are not ignored, NUL-terminated', async () => {
    write('notes/new.md', '1')
    write('notes/other.md', '1')
    expect(await changes()).toEqual({ changes: '', untracked: 'notes/new.md\0notes/other.md\0' })
  })

  it('lists no file under a gitignored folder', async () => {
    appendFileSync(join(worktree, '.git', 'info', 'exclude'), 'dist/\n')
    write('dist/bundle.js', '1')
    expect(await changes()).toEqual({ changes: '', untracked: '' })
  })

  it('lists no file under the agent state folder .agent-flow, though untracked and not ignored', async () => {
    write('.agent-flow/plan.json', '{}')
    write('notes/kept.md', '1')
    expect(await changes()).toEqual({ changes: '', untracked: 'notes/kept.md\0' })
  })

  it('takes origin/main as the remote-tracking ref, never a local branch of that name', async () => {
    run('branch', 'origin/main', 'main')
    write('core/a.ts', '2')
    expect(await changes()).toEqual({ changes: 'core/a.ts\0', untracked: '' })
  })

  it('runs neither the fsmonitor hook nor an external diff the repository configures', async () => {
    const marker = join(root, 'ran')
    const program = join(root, 'program')
    writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\n`)
    chmodSync(program, 0o755)
    run('config', 'core.fsmonitor', program)
    run('config', 'diff.external', program)
    write('core/a.ts', '2')
    expect(await changes()).toEqual({ changes: 'core/a.ts\0', untracked: '' })
    expect(existsSync(marker)).toBe(false)
  })

  it('reads no replace ref: a commit replaced by an empty tree changes nothing listed', async () => {
    const emptyTree = run('hash-object', '-t', 'tree', '-w', '/dev/null')
    const empty = run('commit-tree', emptyTree, '-m', 'empty')
    run('replace', run('rev-parse', 'origin/main'), empty)
    run('replace', run('rev-parse', 'main'), empty)
    write('core/a.ts', '2')
    expect(await changes()).toEqual({ changes: 'core/a.ts\0', untracked: '' })
  })

  // Security F3: git never looks inside a submodule's work tree, yet a submodule whose commit moved is listed.
  it('lists a submodule whose commit moved, and not one whose work tree is only dirty', async () => {
    const sub = join(root, 'sub')
    mkdirSync(sub)
    const inSub = (...args: string[]): string =>
      execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
        cwd: sub,
        encoding: 'utf8',
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      }).trim()
    inSub('init', '-q', '-b', 'main')
    writeFileSync(join(sub, 'tracked.txt'), '1')
    inSub('add', '-A')
    inSub('commit', '-q', '-m', 'sub base')
    run('-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'mod')
    commitAll('add the submodule')
    run('update-ref', 'refs/remotes/origin/main', 'HEAD')
    const mod = join(worktree, 'mod')
    writeFileSync(join(mod, 'tracked.txt'), 'dirty')
    expect(await changes()).toEqual({ changes: '', untracked: '' })
    execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.invalid', 'commit', '-q', '-am', 'moved'], {
      cwd: mod,
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    })
    expect(await changes()).toEqual({ changes: 'mod\0', untracked: '' })
  })

  it('diffs a changed .feature file whole, with a/ and b/ prefixes and no colour whatever the repository configures', async () => {
    write('features/a.feature', 'Feature: a\n  Scenario: s\n    Then old\n')
    run('update-ref', 'refs/remotes/origin/main', commitAll('feature'))
    run('config', 'diff.noprefix', 'true')
    run('config', 'color.diff', 'always')
    run('config', 'diff.context', '0')
    write('features/a.feature', 'Feature: a\n  Scenario: s\n    Then new\n')
    const read = await changes()
    expect(read).toMatchObject({ changes: 'features/a.feature\0', untracked: '' })
    expect('features' in read ? read.features : '').toContain(
      '--- a/features/a.feature\n+++ b/features/a.feature\n@@ -1,3 +1,3 @@\n Feature: a\n   Scenario: s\n-    Then old\n+    Then new\n',
    )
  })

  // Security F1: neither a -diff attribute nor a NUL byte turns the .feature diff into "Binary files differ".
  it('diffs a .feature file as text despite a -diff attribute and a NUL byte', async () => {
    write('features/a.feature', '@scenario:S4\nScenario: s\n  Then old\n')
    run('update-ref', 'refs/remotes/origin/main', commitAll('feature'))
    mkdirSync(join(worktree, '.git', 'info'), { recursive: true })
    appendFileSync(join(worktree, '.git', 'info', 'attributes'), '*.feature -diff\n')
    write('features/a.feature', '# \0\n@scenario:S4\nScenario: s\n  Then new\n')
    const read = await changes()
    expect('features' in read ? read.features : '').toContain(
      '+++ b/features/a.feature\n@@ -1,3 +1,4 @@\n+# \0\n @scenario:S4\n Scenario: s\n-  Then old\n+  Then new\n',
    )
  })

  it('reports a git failure when the target ref does not exist', async () => {
    run('update-ref', '-d', 'refs/remotes/origin/main')
    expect(await changes()).toEqual({ unavailable: 'git-failed' })
  })
})
