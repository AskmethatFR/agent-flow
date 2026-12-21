import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { act } from 'react-test-renderer'
import { After, Before, Given, Then } from '@cucumber/cucumber'
import { validateRequests } from '@agent-flow/core/contracts'
import { createGetSnapshot, createGhRunner, createGitRunner, resolveOnPath } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { execFile } from '../support/child-process-double.ts'
import type { PanelWorld } from '../support/panel-host.ts'

// #227 unreadable-git (S1): the worktree is a real git repository whose origin/main the scenario deletes or stubs out;
// the daemon runs git through the child-process double, and the failing row decides which binary the runner gets.
type UnreadableGitWorld = PanelWorld & {
  sandbox: string
  home: string
  commits: Record<string, string>
  // The git binary the failing row hands the runner: null when none resolves, else the real git or a stub.
  gitPath: string | null
  // Paths the error text must never echo: git's own output, and the paths the scenario provoked in the worktree.
  forbidden: string[]
  // The file the hanging stub writes when it runs, and when the poll started, for the timeout row.
  marker?: string
  startedAt?: number
  // The daemon's reply to the panel's last snapshot call: git runs for real, so the reply comes after real I/O.
  pending?: Promise<unknown>
}

// recordScope (out-of-scope.steps.ts) plans under '#225'; the To decide section ends where that plan begins.
const recordedIssue = '#225'

const QUESTION = 'Which table holds the orders for the nightly export?'

Before({ tags: '@feature:unreadable-git' }, function (this: UnreadableGitWorld) {
  this.sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'unreadable-git-')))
  this.home = join(this.sandbox, 'home')
  this.root = join(this.sandbox, 'worktree')
  this.commits = {}
  this.gitPath = null
  this.forbidden = [this.root, 'core/src/drift/loop.ts', '.agent-flow', 'requests.jsonl']
  mkdirSync(this.home)
  mkdirSync(this.root)
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date(),
    ciStatus: createGhRunner(execFile, resolveOnPath(process.env, 'gh')),
    home: this.home,
    gitChanges: (worktree, target, base) => createGitRunner(execFile, this.gitPath)(worktree, target, base),
  })
  this.daemon = {
    [getSnapshotRpc.name]: (input, { paseo }) => {
      this.pending = getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
      return this.pending
    },
  }
})

// Only the folder this scenario created; panel-host.ts removes the worktree inside it.
After({ tags: '@feature:unreadable-git' }, function (this: UnreadableGitWorld) {
  rmSync(this.sandbox, { recursive: true, force: true })
})

Given('a pending request {string} in requests.jsonl', function (this: UnreadableGitWorld, id: string) {
  const line = JSON.stringify({
    id,
    at: '2026-12-08T09:45:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: QUESTION,
    blocking: true,
  })
  assert.ok(validateRequests(line).accepted, 'the request line must satisfy the frozen contract')
  writeFileSync(join(this.root, '.agent-flow', 'requests.jsonl'), `${line}\n`)
})

Given('git is missing from the PATH', function (this: UnreadableGitWorld) {
  this.gitPath = resolveOnPath({ PATH: '' }, 'git')
  assert.equal(this.gitPath, null, 'an empty PATH resolves no git')
})

// The real git, with the target remote-tracking ref deleted: its diff exits 128 and names that ref on stderr.
Given('git exits with status 128', function (this: UnreadableGitWorld) {
  this.gitPath = resolveOnPath(process.env, 'git')
  assert.ok(this.gitPath !== null, 'the row needs the machine git')
  const removed = spawnSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: this.root, encoding: 'utf8' })
  assert.equal(removed.status, 0, removed.stderr)
  writeFileSync(join(this.root, 'leak-9f3a.md'), 'a path git would have listed\n')
  this.forbidden.push('refs/remotes/origin/main', 'leak-9f3a.md')
})

// The daemon's own 10 s timeout is what trips: the stub outlives it and execFile kills it. The marker only appears
// when the stub runs, so a noexec tempdir or an instantly failing spawn cannot pass this row for the same reason.
Given('git does not answer within 10 s', function (this: UnreadableGitWorld) {
  this.marker = join(this.sandbox, 'stub-ran')
  this.startedAt = Date.now()
  this.gitPath = stubGit(this, `#!/bin/sh\ntouch '${this.marker}'\nexec sleep 30\n`)
})

// The stub prints a path-bearing sentinel on stderr, then floods stdout past the daemon's 1 MiB bound.
Given('git prints more than 1 MiB', function (this: UnreadableGitWorld) {
  const sentinel = join(this.sandbox, 'leak-sentinel-9f3a', 'secret-path.txt')
  this.gitPath = stubGit(this, `#!/bin/sh\nprintf %s\\n ${sentinel} 1>&2\nyes x | head -c ${1024 * 1024 + 1}\n`)
  this.forbidden.push(sentinel)
})

const stubGit = (world: UnreadableGitWorld, body: string): string => {
  const bin = join(world.sandbox, 'stub-bin')
  mkdirSync(bin)
  const path = join(bin, 'git')
  writeFileSync(path, body, { mode: 0o755 })
  return path
}

// The panel shows the daemon's reply once git answered: the wait runs inside act so the panel renders it.
const settled = async (world: UnreadableGitWorld): Promise<string[]> => {
  await act(async () => {
    await world.pending
    await setImmediate()
  })
  world.texts = world.panel.texts()
  return world.texts
}

// The timeout row lets the daemon's own 10 s git timeout trip, so these steps outlive the 5 s default.
Then('the snapshot carries exactly one git-changes error', { timeout: 30_000 }, async function (this: UnreadableGitWorld) {
  const texts = await settled(this)
  const start = texts.indexOf('Snapshot errors')
  assert.ok(start >= 0, `no errors heading in ${JSON.stringify(texts)}`)
  const errors = texts.slice(start + 1)
  assert.equal(errors.length, 1, JSON.stringify(errors))
  const expected = this.gitPath === null ? 'git-changes · git is not installed' : 'git-changes · cannot be read from git'
  assert.equal(errors[0], expected, JSON.stringify(errors))
  if (this.marker !== undefined) {
    assert.equal(existsSync(this.marker), true, 'the hanging stub never ran, so its timeout was never what failed the read')
    assert.ok(Date.now() - (this.startedAt as number) >= 9_500, "the read failed before the daemon's 10 s timeout")
  }
})

Then(
  'the To decide queue still lists the pending request {string}',
  { timeout: 30_000 },
  async function (this: UnreadableGitWorld, id: string) {
    await settled(this)
    const start = this.texts.indexOf('To decide')
    const end = this.texts.indexOf(recordedIssue)
    assert.ok(start >= 0 && end > start, `no To decide section above the plan in ${JSON.stringify(this.texts)}`)
    // The section's own rows: on a wide screen the step detail column sits between them and the plan.
    const rows = this.panel.textsIn('to-decide').slice(1)
    assert.ok(rows.includes(`Request: ${QUESTION}`), JSON.stringify(rows))
    assert.doesNotThrow(() => this.panel.propsOf(`send-${id}`), `no send button for ${id}`)
  },
)

Then("the error text does not echo any path from git's output", { timeout: 30_000 }, async function (this: UnreadableGitWorld) {
  await settled(this)
  const start = this.texts.indexOf('Snapshot errors')
  assert.ok(start >= 0, `no errors heading in ${JSON.stringify(this.texts)}`)
  const errorText = this.texts.slice(start + 1).join('\n')
  for (const forbidden of this.forbidden) {
    assert.ok(!errorText.includes(forbidden), `the error text echoes ${forbidden}`)
  }
})
