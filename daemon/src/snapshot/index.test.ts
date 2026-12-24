import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveOnPath } from './ci-status'

// The daemon's own wiring, loaded with a home and a PATH of this test: PATH holds git only, so no real gh runs.
describe('the daemon snapshot wiring', () => {
  const saved = { HOME: process.env.HOME, PATH: process.env.PATH, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }
  let root: string

  const restore = (name: keyof typeof saved): void => {
    if (saved[name] === undefined) delete process.env[name]
    else process.env[name] = saved[name]
  }

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'daemon-wiring-')))
  })

  afterEach(() => {
    for (const name of ['HOME', 'PATH', 'XDG_CONFIG_HOME'] as const) restore(name)
    vi.doUnmock('node:os')
    vi.resetModules()
    rmSync(root, { recursive: true, force: true })
  })

  it('lists a file changed outside the recorded scope, from the real git, with the time of the build', async () => {
    const realGit = resolveOnPath(process.env, 'git') as string
    const worktree = join(root, 'worktree')
    const home = join(root, 'home')
    const bin = join(root, 'bin')
    for (const folder of [worktree, home, bin]) mkdirSync(folder)
    symlinkSync(realGit, join(bin, 'git'))
    const git = (...args: string[]): string =>
      execFileSync(realGit, ['-c', 'user.name=A', '-c', 'user.email=a@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
        cwd: worktree,
        encoding: 'utf8',
        env: { PATH: bin, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      }).trim()
    git('init', '-q', '-b', 'work')
    writeFileSync(join(worktree, 'main.ts'), '1')
    git('add', '-A')
    git('commit', '-q', '-m', 'base')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    writeFileSync(join(worktree, 'main.ts'), '2')
    const folder = join(home, '.local/state/agent-flow/worktrees', createHash('sha256').update(worktree).digest('hex'))
    mkdirSync(folder, { recursive: true })
    const scope = JSON.stringify({ issue: '#1', paths: ['core/**'] })
    writeFileSync(join(folder, 'scope-runs.jsonl'), `${JSON.stringify({ at: 'x', invoker: 'pm', base: git('rev-parse', 'HEAD'), target: 'origin/main', scope })}\n`)
    const step = { id: 's1', title: 'Build', role: 'dev-a', status: 'in_progress', origin: 'planned', startedAt: '2026-12-10T09:00:00Z', endedAt: null }
    mkdirSync(join(worktree, '.agent-flow'))
    writeFileSync(join(worktree, '.agent-flow', 'plan.json'), JSON.stringify({ issue: '#1', title: 'Wiring', steps: [step] }))

    process.env.HOME = home
    process.env.PATH = bin
    process.env.XDG_CONFIG_HOME = join(root, 'config')
    // os.homedir() reads the process's own HOME, not the copy a worker thread (Stryker's runner) gets from the line above.
    vi.resetModules()
    vi.doMock('node:os', async (original) => ({ ...(await original<typeof import('node:os')>()), homedir: () => home }))
    const { getSnapshot } = await import('./index')
    const workspaces = { ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot: worktree } } }) }) }
    const reply = await getSnapshot({ workspaceId: 'w1' }, workspaces, { list: async () => ({ entries: [] }) })

    if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
    expect(reply.snapshot.queue.map(({ type, text, step: itemStep }) => [type, text, itemStep])).toEqual([['out_of_scope', 'main.ts', null]])
    expect(reply.snapshot.errors).toEqual([{ file: 'ci-status', location: null, field: null, message: 'gh is not installed' }])
    expect(reply.snapshot.worktreeBranch).toBe('work')
    expect(reply.snapshot.steps[0]?.timeSpent?.milliseconds).toBeGreaterThan(0)
  })
})
