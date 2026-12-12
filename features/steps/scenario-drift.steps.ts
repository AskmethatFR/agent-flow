import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { act } from 'react-test-renderer'
import { After, Before, Given, Then } from '@cucumber/cucumber'
import { createGetSnapshot, createGhRunner, createGitRunner, resolveOnPath } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { execFile } from '../support/child-process-double.ts'
import { stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

// #232 scenario-drift (S1, S5): the worktree is a real git repository whose origin/main is a remote-tracking ref; the
// scope writer's run is recorded in the host state of this scenario's home; the daemon runs git for real.
type ScenarioDriftWorld = PanelWorld & {
  sandbox: string
  home: string
  base: string
  feature: string
  // The fields the shared steps of proposed-step-drift.steps.ts read.
  issue: string
  itemStepRow?: number
  pending?: Promise<unknown>
}

const issue = '#232'

const git = (world: ScenarioDriftWorld, ...args: string[]): { status: number | null; stdout: string } => {
  const run = spawnSync(
    'git',
    ['-c', 'user.name=Agent Flow', '-c', 'user.email=agent-flow@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: world.root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } },
  )
  return { status: run.status, stdout: run.stdout.trim() }
}

const gitOk = (world: ScenarioDriftWorld, ...args: string[]): string => {
  const run = git(world, ...args)
  assert.equal(run.status, 0, `git ${args.join(' ')}`)
  return run.stdout
}

const scenario = (id: string, step: string): string => `\n  @scenario:${id}\n  Scenario: ${id} of the sample\n    Given a list\n    ${step}\n`

const featureText = (...scenarios: string[]): string => `@feature:sample\nFeature: A sample\n${scenarios.join('')}`

const writeFeature = (world: ScenarioDriftWorld, text: string): void => {
  mkdirSync(join(world.root, world.feature, '..'), { recursive: true })
  writeFileSync(join(world.root, world.feature), text)
}

const hostFolderOf = (world: ScenarioDriftWorld): string =>
  join(world.home, '.local/state/agent-flow/worktrees', createHash('sha256').update(world.root).digest('hex'))

Before({ tags: '@feature:scenario-drift' }, function (this: ScenarioDriftWorld) {
  this.sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'scenario-drift-')))
  this.home = join(this.sandbox, 'home')
  this.root = join(this.sandbox, 'worktree')
  this.issue = issue
  mkdirSync(this.home)
  mkdirSync(this.root)
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date(),
    ciStatus: createGhRunner(execFile, resolveOnPath(process.env, 'gh')),
    home: this.home,
    gitChanges: createGitRunner(execFile, resolveOnPath(process.env, 'git')),
  })
  this.daemon = {
    [getSnapshotRpc.name]: (input, { paseo }) => {
      this.pending = getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
      return this.pending
    },
  }
})

// Only the folder this scenario created; panel-host.ts removes the worktree inside it.
After({ tags: '@feature:scenario-drift' }, function (this: ScenarioDriftWorld) {
  rmSync(this.sandbox, { recursive: true, force: true })
})

// The feature file is in scope, so only a changed scenario can be listed; the target ref points at the recorded base,
// as it does when the writer first runs on a fresh branch.
const recordBase = (world: ScenarioDriftWorld, feature: string, text: string, target = 'origin/main'): void => {
  world.feature = feature
  gitOk(world, 'init', '-q', '-b', 'work')
  writeFileSync(join(world.root, '.gitignore'), '.agent-flow/\n')
  writeFeature(world, text)
  gitOk(world, 'add', '-A')
  gitOk(world, 'commit', '-q', '-m', 'base')
  world.base = gitOk(world, 'rev-parse', 'HEAD')
  gitOk(world, 'branch', 'main')
  gitOk(world, 'update-ref', `refs/remotes/${target}`, 'HEAD')
  const scope = `${JSON.stringify({ issue, paths: [feature] }, null, 2)}\n`
  const run = { at: '2026-12-10T09:00:00.000Z', invoker: 'pm', base: world.base, target, scope }
  mkdirSync(hostFolderOf(world), { recursive: true, mode: 0o700 })
  writeFileSync(join(hostFolderOf(world), 'scope-runs.jsonl'), `${JSON.stringify(run)}\n`, { mode: 0o600 })
  mkdirSync(join(world.root, '.agent-flow'))
  writeFileSync(join(world.root, '.agent-flow', 'scope.json'), scope)
  const plan = { issue, title: 'Scenario drift', steps: [stepOf('s1', 'Implement', 'in_progress', '2026-12-10T09:00:00Z')] }
  writeFileSync(join(world.root, '.agent-flow', 'plan.json'), JSON.stringify(plan))
}

Given(
  'a recorded base where {string} has the scenario {string} with the step {string}',
  function (this: ScenarioDriftWorld, feature: string, id: string, step: string) {
    recordBase(this, feature, featureText(scenario(id, step)))
  },
)

// The agent's edit in the working tree, not committed.
Given('the step is now {string}', function (this: ScenarioDriftWorld, step: string) {
  const text = fs.readFileSync(join(this.root, this.feature), 'utf8')
  const lines = text.split('\n')
  assert.equal(lines.filter((line) => line.trim().startsWith('Then ')).length, 1, text)
  writeFeature(this, lines.map((line) => (line.trim().startsWith('Then ') ? `    ${step}` : line)).join('\n'))
})

Given(
  'a recorded target ref {string} and a recorded base where {string} has the scenario {string}',
  function (this: ScenarioDriftWorld, target: string, feature: string, id: string) {
    recordBase(this, feature, featureText(scenario(id, 'Then the list is empty')), target)
  },
)

Given(
  '{string} gained commits that changed the step of {string} and added the scenario {string} after the recorded base',
  function (this: ScenarioDriftWorld, target: string, changed: string, added: string) {
    gitOk(this, 'switch', '-q', '-c', 'upstream', `refs/remotes/${target}`)
    writeFeature(this, featureText(scenario(changed, 'Then the list shows 1 item')))
    gitOk(this, 'commit', '-q', '-am', `change ${changed}`)
    writeFeature(this, featureText(scenario(changed, 'Then the list shows 1 item'), scenario(added, 'Then the list is sorted')))
    gitOk(this, 'commit', '-q', '-am', `add ${added}`)
    gitOk(this, 'update-ref', `refs/remotes/${target}`, 'HEAD')
    gitOk(this, 'switch', '-q', 'work')
  },
)

Given('the recorded base is still an ancestor of HEAD', function (this: ScenarioDriftWorld) {
  assert.equal(git(this, 'merge-base', '--is-ancestor', this.base, 'HEAD').status, 0)
})

// The rows of the To decide section once the daemon's reply, which waits on real git, reached the panel.
const settled = async (world: ScenarioDriftWorld): Promise<string[]> => {
  await act(async () => {
    await world.pending
    await setImmediate()
  })
  world.texts = world.panel.texts()
  assert.ok(!world.texts.includes('Snapshot errors'), JSON.stringify(world.texts))
  const start = world.texts.indexOf('To decide')
  const end = world.texts.indexOf(issue)
  assert.ok(start >= 0 && end > start, `no To decide section above the plan in ${JSON.stringify(world.texts)}`)
  return world.texts.slice(start + 1, end)
}

const outOfSpecRows = (rows: readonly string[]): number[] =>
  rows.flatMap((row, index) => (row === 'Type: out_of_spec' ? [index] : []))

Then(
  'the To decide queue lists one out_of_spec item for {string} scenario {string}',
  async function (this: ScenarioDriftWorld, feature: string, id: string) {
    const rows = await settled(this)
    const [typeRow, ...others] = outOfSpecRows(rows)
    assert.ok(typeRow !== undefined && others.length === 0, JSON.stringify(rows))
    assert.deepEqual(rows.slice(typeRow - 1, typeRow + 2), [
      `Detected: ${feature}, scenario ${id}: a step changed`,
      'Type: out_of_spec',
      'Step: Issue-level',
    ])
    this.itemStepRow = typeRow + 1
  },
)

Then('the To decide queue lists no out_of_spec item', async function (this: ScenarioDriftWorld) {
  const rows = await settled(this)
  assert.deepEqual(outOfSpecRows(rows), [], JSON.stringify(rows))
})
