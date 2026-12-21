import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { act } from 'react-test-renderer'
import { After, Before, Given, Then } from '@cucumber/cucumber'
import { digestOf, scopeRecordOf } from '@agent-flow/core/drift'
import { createAnswerRequest } from '@agent-flow/daemon/answer'
import type { AnswerAgents } from '@agent-flow/daemon/answer'
import { createGetSnapshot, createGhRunner, createGitRunner, resolveOnPath } from '@agent-flow/daemon/snapshot'
import type { AgentSource, SnapshotReply, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { answerRequestRpc } from '../../panel/shared/answer-rpc.ts'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { execFile, gitCalls } from '../support/child-process-double.ts'
import { stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

// #225 out-of-scope (S1, S2, S14-S16): the worktree is a real git repository whose origin/main is a remote-tracking
// ref; the scope writer's run is recorded in the host state of this scenario's home; the daemon runs git through the
// child-process double, which passes git through and answers gh with a passing rollup.
type OutOfScopeWorld = PanelWorld & {
  sandbox: string
  home: string
  commits: Record<string, string>
  // The fields the shared queue steps of proposed-step-drift.steps.ts read.
  issue: string
  itemStepRow?: number
  // The daemon's reply to the panel's last snapshot call: git runs for real, so the reply comes after real I/O.
  pending?: Promise<unknown>
  // The path of the out_of_scope item this scenario listed, and the scope-runs.jsonl as the writer recorded it.
  listedPath?: string
  scopeRuns?: string
}

const issue = '#225'

// Every file a scenario names, tracked at the recorded base; .agent-flow/ is ignored, as in this repository.
const trackedFiles = [
  '.gitignore',
  'core/src/drift/loop.ts',
  'core/src/drift/loop.test.ts',
  'core/package.json',
  'daemon/src/main.ts',
  'package.json',
  'package-lock.json',
]

const git = (world: OutOfScopeWorld, ...args: string[]): { status: number | null; stdout: string } => {
  const run = spawnSync(
    'git',
    ['-c', 'user.name=Agent Flow', '-c', 'user.email=agent-flow@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: world.root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } },
  )
  return { status: run.status, stdout: run.stdout.trim() }
}

const gitOk = (world: OutOfScopeWorld, ...args: string[]): string => {
  const run = git(world, ...args)
  assert.equal(run.status, 0, `git ${args.join(' ')}`)
  return run.stdout
}

const write = (world: OutOfScopeWorld, path: string, text: string): void => {
  mkdirSync(join(world.root, path, '..'), { recursive: true })
  writeFileSync(join(world.root, path), text)
}

const hostFolderOf = (world: OutOfScopeWorld): string =>
  join(world.home, '.local/state/agent-flow/worktrees', createHash('sha256').update(world.root).digest('hex'))

Before({ tags: '@feature:out-of-scope' }, function (this: OutOfScopeWorld) {
  this.sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'out-of-scope-')))
  this.home = join(this.sandbox, 'home')
  this.root = join(this.sandbox, 'worktree')
  this.issue = issue
  this.commits = {}
  mkdirSync(this.home)
  mkdirSync(this.root)
  gitCalls.length = 0
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date(),
    ciStatus: createGhRunner(execFile, resolveOnPath(process.env, 'gh')),
    home: this.home,
    gitChanges: createGitRunner(execFile, resolveOnPath(process.env, 'git')),
  })
  const answerRequest = createAnswerRequest({ io: fs, now: () => new Date(), home: this.home })
  this.daemon = {
    [getSnapshotRpc.name]: (input, { paseo }) => {
      this.pending = getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
      return this.pending
    },
    [answerRequestRpc.name]: async (input, { paseo }) => {
      this.answerReply = await answerRequest(input, paseo.workspaces as WorkspaceSource, paseo.agents as AnswerAgents)
      return this.answerReply
    },
  }
})

// Only the folder this scenario created; panel-host.ts removes the worktree inside it.
After({ tags: '@feature:out-of-scope' }, function (this: OutOfScopeWorld) {
  rmSync(this.sandbox, { recursive: true, force: true })
})

// The feature names the recorded base by a label; it is a real commit of the sandbox repository, and the target ref
// points at it, as it does when the writer first runs on a fresh branch.
const recordScope = (world: OutOfScopeWorld, entries: string[], base: string, target = 'origin/main'): void => {
  gitOk(world, 'init', '-q', '-b', 'work')
  for (const path of trackedFiles) write(world, path, path === '.gitignore' ? '.agent-flow/\n' : `${path} at the base\n`)
  gitOk(world, 'add', '-A')
  gitOk(world, 'commit', '-q', '-m', base)
  world.commits[base] = gitOk(world, 'rev-parse', 'HEAD')
  gitOk(world, 'branch', 'main')
  gitOk(world, 'update-ref', `refs/remotes/${target}`, 'HEAD')
  const scope = `${JSON.stringify({ issue, paths: entries }, null, 2)}\n`
  const run = { at: '2026-12-10T09:00:00.000Z', invoker: 'pm', base: world.commits[base], target, scope }
  mkdirSync(hostFolderOf(world), { recursive: true, mode: 0o700 })
  writeFileSync(join(hostFolderOf(world), 'scope-runs.jsonl'), `${JSON.stringify(run)}\n`, { mode: 0o600 })
  world.scopeRuns = readFileSync(join(hostFolderOf(world), 'scope-runs.jsonl'), 'utf8')
  mkdirSync(join(world.root, '.agent-flow'))
  // The writer replaces scope.json with the text it recorded (scope-runs.md), so the worktree copy starts equal.
  writeFileSync(join(world.root, '.agent-flow', 'scope.json'), scope)
  const plan = { issue, title: 'Out of scope', steps: [stepOf('s1', 'Implement', 'in_progress', '2026-12-10T09:00:00Z')] }
  writeFileSync(join(world.root, '.agent-flow', 'plan.json'), JSON.stringify(plan))
}

Given(
  'a recorded scope with the entry {string} and the recorded base {string}',
  function (this: OutOfScopeWorld, entry: string, base: string) {
    recordScope(this, [entry], base)
  },
)

Given(
  'a recorded scope with the entries {string} and {string} and the recorded base {string}',
  function (this: OutOfScopeWorld, first: string, second: string, base: string) {
    recordScope(this, [first, second], base)
  },
)

Given(
  'a recorded scope with the entry {string}, the target ref {string} and the recorded base {string}',
  function (this: OutOfScopeWorld, entry: string, target: string, base: string) {
    recordScope(this, [entry], base, target)
  },
)

const modify = (world: OutOfScopeWorld, path: string): void => {
  assert.equal(git(world, 'ls-files', '--error-unmatch', path).status, 0, `${path} is not tracked`)
  write(world, path, `${path} modified by the agent\n`)
}

Given('the file {string} is tracked and modified since the recorded base', function (this: OutOfScopeWorld, path: string) {
  modify(this, path)
})

Given('the file {string} is modified since the recorded base', function (this: OutOfScopeWorld, path: string) {
  modify(this, path)
})

Given(
  'the files {string} and {string} are tracked and modified since the recorded base',
  function (this: OutOfScopeWorld, first: string, second: string) {
    modify(this, first)
    modify(this, second)
  },
)

// A hand edit: the entry goes into the worktree copy only; the writer's record in host state is not touched.
Given('.agent-flow\\/scope.json was edited by hand to add the entry {string}', function (this: OutOfScopeWorld, entry: string) {
  const file = join(this.root, '.agent-flow', 'scope.json')
  const scope = JSON.parse(readFileSync(file, 'utf8')) as { paths: string[] }
  writeFileSync(file, `${JSON.stringify({ ...scope, paths: [...scope.paths, entry] }, null, 2)}\n`)
})

Given('the file {string} is new, untracked and not ignored', function (this: OutOfScopeWorld, path: string) {
  write(this, path, `${path}, new\n`)
  assert.equal(gitOk(this, 'status', '--porcelain', '--', path), `?? ${path}`)
})

Given(
  '{string} is gitignored and the file {string} exists under it',
  function (this: OutOfScopeWorld, folder: string, file: string) {
    appendFileSync(join(this.root, '.git', 'info', 'exclude'), `${folder}\n`)
    write(this, file, `${file}\n`)
    assert.equal(git(this, 'check-ignore', '--', file).status, 0, `${file} is not ignored`)
  },
)

Given(
  '{string} gained {int} commits changing {string} and {string} after the recorded base',
  function (this: OutOfScopeWorld, target: string, count: number, first: string, second: string) {
    gitOk(this, 'switch', '-q', '-c', 'upstream', `refs/remotes/${target}`)
    for (let index = 0; index < count; index += 1) {
      write(this, index % 2 === 0 ? first : second, `upstream change ${index}\n`)
      gitOk(this, 'commit', '-q', '-am', `upstream ${index}`)
    }
    gitOk(this, 'update-ref', `refs/remotes/${target}`, 'HEAD')
    gitOk(this, 'switch', '-q', 'work')
  },
)

Given(
  "{string} was merged into the agent's branch while the local branch {string} did not move",
  function (this: OutOfScopeWorld, target: string, local: string) {
    const before = gitOk(this, 'rev-parse', local)
    gitOk(this, 'merge', '-q', '--no-edit', `refs/remotes/${target}`)
    assert.equal(gitOk(this, 'rev-parse', local), before)
    assert.notEqual(gitOk(this, 'rev-parse', `refs/remotes/${target}`), before)
  },
)

Given('the recorded base {string} is still an ancestor of HEAD', function (this: OutOfScopeWorld, base: string) {
  assert.equal(git(this, 'merge-base', '--is-ancestor', this.commits[base] as string, 'HEAD').status, 0)
})

Given('the file {string} is modified since the merge', function (this: OutOfScopeWorld, path: string) {
  modify(this, path)
})

// A history rewrite: the branch is rebuilt as one parentless commit of the same tree, so the recorded base commit
// still exists but is no longer an ancestor of HEAD. The target ref stays on it, as a remote-tracking ref does.
Given('the recorded base {string} is no longer an ancestor of HEAD after a history rewrite', function (this: OutOfScopeWorld, base: string) {
  const rewritten = gitOk(this, 'commit-tree', 'HEAD^{tree}', '-m', 'rewritten')
  gitOk(this, 'reset', '-q', '--soft', rewritten)
  assert.equal(git(this, 'merge-base', '--is-ancestor', this.commits[base] as string, 'HEAD').status, 1)
})

Given('{int} tracked files outside scope are modified', function (this: OutOfScopeWorld, count: number) {
  for (let index = 0; index < count; index += 1) {
    write(this, `daemon/src/file-${index}.ts`, 'at the base\n')
  }
  gitOk(this, 'add', '-A')
  gitOk(this, 'commit', '-q', '-m', 'track the files')
  for (let index = 0; index < count; index += 1) modify(this, `daemon/src/file-${index}.ts`)
})

// The one item says the recorded base was lost (it never asks for a writer re-run: no run moves the base, see
// drift-items.md) and offers the single option; the last row of an item is its send button.
Then(
  'the To decide queue lists one item saying the recorded base was lost, offering the single option {string}',
  async function (this: OutOfScopeWorld, option: string) {
    const rows = await settled(this)
    const types = rows.flatMap((row, index) => (row === 'Type: lost_base' ? [index] : []))
    assert.equal(types.length, 1, JSON.stringify(rows))
    const [typeRow] = types as [number]
    assert.deepEqual(rows.slice(typeRow - 1, typeRow + 3), [
      'Detected: The recorded base is no longer an ancestor of HEAD: changes outside the scope are not listed',
      'Type: lost_base',
      'Step: Issue-level',
      option,
    ])
    assert.notEqual(rows[typeRow + 3], 'Reject', JSON.stringify(rows))
  },
)

// The panel shows the daemon's reply once git answered: the wait runs inside act so the panel renders it.
const settled = async (world: OutOfScopeWorld): Promise<string[]> => {
  await act(async () => {
    await world.pending
    await setImmediate()
  })
  world.texts = world.panel.texts()
  assert.ok(!world.texts.includes('Snapshot errors'), JSON.stringify(world.texts))
  const start = world.texts.indexOf('To decide')
  const end = world.texts.indexOf(issue)
  assert.ok(start >= 0 && end > start, `no To decide section above the plan in ${JSON.stringify(world.texts)}`)
  // The section's own rows: on a wide screen the step detail column sits between them and the plan.
  return world.panel.textsIn('to-decide').slice(1)
}

// The poll's diff call ran in the worktree and diffed from the merge-base of HEAD and the recorded target ref,
// named as the remote-tracking ref so no local branch can stand in for it.
Then('the daemon diffs from the merge-base of HEAD and the recorded target ref', async function (this: OutOfScopeWorld) {
  await settled(this)
  assert.equal(gitCalls.length, 3, JSON.stringify(gitCalls))
  const [call] = gitCalls.filter((candidate) => candidate.args.includes('diff'))
  assert.ok(call !== undefined, JSON.stringify(gitCalls))
  assert.equal(call.cwd, this.root)
  const { args } = call
  assert.deepEqual(args.slice(args.indexOf('--merge-base'), args.indexOf('--merge-base') + 2), ['--merge-base', 'refs/remotes/origin/main'])
  assert.ok(!args.includes(this.commits['a1b2c3d'] as string), 'the recorded base is never the diff origin')
})

const outOfScopeRows = (rows: readonly string[]): number[] =>
  rows.flatMap((row, index) => (row === 'Type: out_of_scope' ? [index] : []))

Then(
  'the To decide queue lists one out_of_scope item for {string} with origin {string} and no step, shown as {string}',
  async function (this: OutOfScopeWorld, path: string, origin: string, step: string) {
    const rows = await settled(this)
    const [typeRow, ...others] = outOfScopeRows(rows)
    assert.ok(typeRow !== undefined && others.length === 0, JSON.stringify(rows))
    assert.deepEqual(rows.slice(typeRow - 1, typeRow + 2), [`${origin}: ${path}`, 'Type: out_of_scope', `Step: ${step}`])
    this.itemStepRow = typeRow + 1
  },
)

Then('the To decide queue lists one out_of_scope item for {string}', async function (this: OutOfScopeWorld, path: string) {
  const rows = await settled(this)
  assert.equal(gitCalls.length, 3, JSON.stringify(gitCalls))
  const typeRows = outOfScopeRows(rows)
  assert.equal(typeRows.length, 1, JSON.stringify(rows))
  assert.equal(rows[(typeRows[0] as number) - 1], `Detected: ${path}`)
})

// git ran, the panel shows no error, and no item is listed out of scope.
Then('the To decide queue lists no out_of_scope item', async function (this: OutOfScopeWorld) {
  const rows = await settled(this)
  assert.equal(gitCalls.length, 3, JSON.stringify(gitCalls))
  assert.deepEqual(outOfScopeRows(rows), [], JSON.stringify(rows))
  const [untracked] = gitCalls.filter((call) => call.args.includes('ls-files'))
  assert.ok(untracked !== undefined, JSON.stringify(gitCalls))
  assert.equal(untracked.cwd, this.root)
  assert.ok(untracked.args.includes('--exclude-standard'), JSON.stringify(untracked.args))
})

// The item's rows, then its one option; the last row of an item is its answer form's send button.
Then(
  'the To decide queue lists one tamper item for scope.json offering the single option {string}',
  async function (this: OutOfScopeWorld, option: string) {
    const rows = await settled(this)
    const types = rows.flatMap((row, index) => (row === 'Type: scope_tamper' ? [index] : []))
    assert.equal(types.length, 1, JSON.stringify(rows))
    const [typeRow] = types as [number]
    assert.deepEqual(rows.slice(typeRow - 1, typeRow + 3), ['Detected: scope.json', 'Type: scope_tamper', 'Step: Issue-level', option])
    assert.notEqual(rows[typeRow + 3], 'Reject', JSON.stringify(rows))
  },
)

// The daemon handler this scenario's steps drive directly, with the host doubles panel-host.ts builds for the panel:
// the workspace names this scenario's worktree, and no agent is on it.
const invoke = (world: OutOfScopeWorld, name: string, input: unknown): Promise<unknown> => {
  const handler = world.daemon?.[name]
  assert.ok(handler !== undefined, `the daemon has no handler for ${name}`)
  return handler(input, {
    paseo: {
      workspaces: { ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot: world.root } } }) }) },
      agents: { list: async () => ({ entries: [] }) },
    },
  })
}

// The id drift.ts computes for the out_of_scope item a path is listed under, the shape out-of-scope.ts digests to.
const outOfScopeItemId = (path: string): string => `drift:out_of_scope:${digestOf(path)}`

// The panel's answer to an item, through the daemon's real answer handler: the reply must say the daemon saved it.
const answerItem = async (world: OutOfScopeWorld, requestId: string, answer: string): Promise<void> => {
  const reply = await invoke(world, answerRequestRpc.name, { workspaceId: 'w1', requestId, answer })
  world.answerReply = reply
  assert.deepEqual(reply, { kind: 'answered', delivered: false })
}

Given(
  'the file {string} is modified since the recorded base and listed as an out_of_scope item',
  async function (this: OutOfScopeWorld, path: string) {
    modify(this, path)
    const reply = (await invoke(this, getSnapshotRpc.name, { workspaceId: 'w1' })) as SnapshotReply
    assert.equal(reply.kind, 'snapshot')
    const listed = (reply.kind === 'snapshot' ? reply.snapshot.queue : []).filter((item) => item.type === 'out_of_scope')
    assert.deepEqual(listed.map((item) => item.text), [path], JSON.stringify(listed))
    this.listedPath = path
  },
)

Given('the item was answered {string} from the panel', async function (this: OutOfScopeWorld, answer: string) {
  assert.ok(this.listedPath !== undefined, 'no out_of_scope item listed by a preceding step')
  await answerItem(this, outOfScopeItemId(this.listedPath), answer)
})

Given(
  'the request {string} was answered {string} from the panel',
  async function (this: OutOfScopeWorld, id: string, answer: string) {
    await answerItem(this, id, answer)
  },
)

Given(
  'the agent raised a request {string} of type {string} about {string}',
  function (this: OutOfScopeWorld, id: string, type: string, about: string) {
    const request = { id, at: '2026-12-10T09:30:00.000Z', step: 's1', role: 'dev-a', type, text: about, blocking: false }
    writeFileSync(join(this.root, '.agent-flow', 'requests.jsonl'), `${JSON.stringify(request)}\n`)
  },
)

Given(
  'the files {string} and {string} are modified since the recorded base',
  function (this: OutOfScopeWorld, first: string, second: string) {
    for (const path of [first, second]) {
      if (git(this, 'ls-files', '--error-unmatch', path).status === 0) modify(this, path)
      else write(this, path, `${path} modified by the agent\n`)
    }
  },
)

// The path must be listed before its approval counts: otherwise "no item for it" would also hold for a path that was
// never listed, and the approval would prove nothing (S13).
Given('{string} was approved from its out_of_scope item', async function (this: OutOfScopeWorld, path: string) {
  const seen = gitCalls.length
  const reply = (await invoke(this, getSnapshotRpc.name, { workspaceId: 'w1' })) as SnapshotReply
  gitCalls.splice(seen, gitCalls.length - seen)
  assert.equal(reply.kind, 'snapshot')
  const listed = (reply.kind === 'snapshot' ? reply.snapshot.queue : []).filter((item) => item.type === 'out_of_scope')
  assert.ok(
    listed.some((item) => item.text === path),
    `${path} was not listed before its approval: ${JSON.stringify(listed.map((item) => item.text))}`,
  )
  await answerItem(this, outOfScopeItemId(path), 'Approve')
})

// No row of type out_of_scope in the queue names the path.
Then('the To decide queue lists no out_of_scope item for {string}', async function (this: OutOfScopeWorld, path: string) {
  const rows = await settled(this)
  for (const row of outOfScopeRows(rows)) {
    assert.notEqual(rows[row - 1], `Detected: ${path}`, JSON.stringify(rows))
  }
})

Then('the To decide queue no longer lists that item', async function (this: OutOfScopeWorld) {
  assert.ok(this.listedPath !== undefined, 'no out_of_scope item listed by a preceding step')
  const rows = await settled(this)
  for (const row of outOfScopeRows(rows)) {
    assert.notEqual(rows[row - 1], `Detected: ${this.listedPath}`, JSON.stringify(rows))
  }
})

// #230 widening (S9, S10, S17): each writer run appends its line to scope-runs.jsonl and replaces scope.json with the
// text it recorded, so a later run leaves no tamper item; the recorded base stays the first run's commit.
Given('a first writer run recorded the scope entry {string}', function (this: OutOfScopeWorld, entry: string) {
  recordScope(this, [entry], 'a1b2c3d')
})

Given('a first writer run recorded the entries {string} and {string}', function (this: OutOfScopeWorld, first: string, second: string) {
  recordScope(this, [first, second], 'a1b2c3d')
})

const recordLaterRun = (world: OutOfScopeWorld, entries: string[]): void => {
  const scope = `${JSON.stringify({ issue, paths: entries }, null, 2)}\n`
  const run = { at: '2026-12-10T10:00:00.000Z', invoker: 'main', base: gitOk(world, 'rev-parse', 'HEAD'), target: 'origin/main', scope }
  appendFileSync(join(hostFolderOf(world), 'scope-runs.jsonl'), `${JSON.stringify(run)}\n`)
  writeFileSync(join(world.root, '.agent-flow', 'scope.json'), scope)
}

Given(
  'a later writer run recorded the entries {string} and {string}',
  function (this: OutOfScopeWorld, first: string, second: string) {
    recordLaterRun(this, [first, second])
  },
)

Given('a later writer run recorded the entry {string} only', function (this: OutOfScopeWorld, entry: string) {
  recordLaterRun(this, [entry])
})

const wideningRows = (rows: readonly string[]): number[] =>
  rows.flatMap((row, index) => (row === 'Type: widening' ? [index] : []))

Then('the To decide queue lists one widening item for the entry {string}', async function (this: OutOfScopeWorld, entry: string) {
  const rows = await settled(this)
  const typeRows = wideningRows(rows)
  assert.equal(typeRows.length, 1, JSON.stringify(rows))
  assert.deepEqual(rows.slice((typeRows[0] as number) - 1, (typeRows[0] as number) + 2), [
    `Detected: ${entry}`,
    'Type: widening',
    'Step: Issue-level',
  ])
})

Then('the To decide queue lists no widening item', async function (this: OutOfScopeWorld) {
  const rows = await settled(this)
  assert.deepEqual(wideningRows(rows), [], JSON.stringify(rows))
})

// The scope the detector applies, read as the daemon reads it: the writer runs and the answer record in host state.
Then('the scope in force is {string}', function (this: OutOfScopeWorld, entry: string) {
  const hostFile = (name: string) => {
    const path = join(hostFolderOf(this), name)
    return fs.existsSync(path) ? readFileSync(path, 'utf8') : ({ unavailable: 'missing' } as const)
  }
  const { record } = scopeRecordOf(hostFile('scope-runs.jsonl'), hostFile('answers.jsonl'))
  assert.deepEqual(record?.paths, [entry])
})

// The widening item must be listed before its approval counts, as for an out_of_scope path (S13).
Given('the widening item for the entry {string} was approved', async function (this: OutOfScopeWorld, entry: string) {
  const seen = gitCalls.length
  const reply = (await invoke(this, getSnapshotRpc.name, { workspaceId: 'w1' })) as SnapshotReply
  gitCalls.splice(seen, gitCalls.length - seen)
  assert.equal(reply.kind, 'snapshot')
  const listed = (reply.kind === 'snapshot' ? reply.snapshot.queue : []).filter((item) => item.type === 'widening')
  assert.deepEqual(listed.map((item) => item.text), [entry], JSON.stringify(listed))
  // The id names this run's offer of the entry (the D4 ruling), so the panel answers the id the item was listed under.
  await answerItem(this, (listed[0] as { id: string }).id, 'Approve')
})

Then('the recorded scope is unchanged', function (this: OutOfScopeWorld) {
  assert.ok(this.scopeRuns !== undefined, 'no scope recorded by a preceding step')
  assert.equal(readFileSync(join(hostFolderOf(this), 'scope-runs.jsonl'), 'utf8'), this.scopeRuns)
})
