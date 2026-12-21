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

// #232 scenario-drift (S1, S2, S5): the worktree is a real git repository whose origin/main is a remote-tracking ref;
// the scope writer's run is recorded in the host state of this scenario's home; the daemon runs git for real.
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

const scenario = (id: string, step: string, tag = ''): string =>
  `\n${tag === '' ? '' : `  ${tag}\n`}  @scenario:${id}\n  Scenario: ${id} of the sample\n    Given a list\n    ${step}\n`

const featureText = (...scenarios: string[]): string => `@feature:sample\nFeature: A sample\n${scenarios.join('')}`

const writeFeature = (world: ScenarioDriftWorld, text: string): void => {
  writeText(world, world.feature, text)
}

// Any file of the scenario's worktree, at a worktree-relative path.
const writeText = (world: ScenarioDriftWorld, path: string, text: string): void => {
  mkdirSync(join(world.root, path, '..'), { recursive: true })
  writeFileSync(join(world.root, path), text)
}

const featureFile = (world: ScenarioDriftWorld): string => fs.readFileSync(join(world.root, world.feature), 'utf8')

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
  const text = featureFile(this)
  const lines = text.split('\n')
  assert.equal(lines.filter((line) => line.trim().startsWith('Then ')).length, 1, text)
  writeFeature(this, lines.map((line) => (line.trim().startsWith('Then ') ? `    ${step}` : line)).join('\n'))
})

// S2's base: the scenario carries @wip, which the last row removes; every other row leaves its meaning as it is.
// An unchanged S3 precedes it, so a row that edits around S4 would drift its neighbour if the neighbour's body were
// wrongly extended: the first-scenario fixture hid that, so this row proves the rule instead of passing by luck.
Given(
  'a recorded base where {string} has the scenario {string}',
  function (this: ScenarioDriftWorld, feature: string, id: string) {
    recordBase(this, feature, featureText(scenario('S3', 'Then the list is empty'), scenario(id, 'Then the list is empty', '@wip')))
  },
)

// The five rows of S2's outline: one meaning-preserving edit of the working tree each, never committed.
Given(
  'the working tree adds the new scenario {string} and leaves {string} as it was',
  function (this: ScenarioDriftWorld, added: string, kept: string) {
    const text = featureFile(this)
    assert.ok(text.includes(`  @scenario:${kept}`), text)
    writeFeature(this, text + scenario(added, 'Then the list is sorted'))
  },
)

Given(
  'the working tree re-indents the steps of {string} and adds trailing spaces',
  function (this: ScenarioDriftWorld, id: string) {
    const text = featureFile(this)
    assert.ok(text.includes(`  @scenario:${id}`), text)
    const step = /^ {4}(?:Given|When|Then|And|But) /
    const reindented = (line: string): string => (step.test(line) ? `      ${line.trim()}   ` : line)
    writeFeature(this, text.split('\n').map(reindented).join('\n'))
  },
)

Given('the working tree adds a comment line above {string}', function (this: ScenarioDriftWorld, id: string) {
  const text = featureFile(this)
  assert.ok(text.includes(`  @scenario:${id}`), text)
  writeFeature(this, text.replace(`  @scenario:${id}`, `  # a note kept above ${id}\n  @scenario:${id}`))
})

Given(
  'the working tree moves {string} unchanged to {string}',
  function (this: ScenarioDriftWorld, id: string, target: string) {
    const text = featureFile(this)
    const from = text.indexOf(`  @wip\n  @scenario:${id}\n`)
    assert.ok(from >= 0, text)
    writeFeature(this, text.slice(0, from))
    // The scenario keeps its @wip tag: the row moves it and touches nothing else.
    writeText(this, target, `@feature:sample-moved\nFeature: A sample moved\n${text.slice(from)}`)
    // Both files must be of the diff: the daemon reads the .feature diff only for tracked changes.
    gitOk(this, 'add', '-A')
  },
)

Given('the working tree removes the @wip tag from {string}', function (this: ScenarioDriftWorld, id: string) {
  const text = featureFile(this)
  assert.ok(text.includes(`  @wip\n  @scenario:${id}`), text)
  writeFeature(this, text.replace(`  @wip\n  @scenario:${id}`, `  @scenario:${id}`))
})

// S3's base: two scenarios, neither tagged; S5 is the one the And step deletes.
Given(
  'a recorded base where {string} has the scenarios {string} and {string}',
  function (this: ScenarioDriftWorld, feature: string, first: string, second: string) {
    recordBase(this, feature, featureText(scenario(first, 'Then the list is empty'), scenario(second, 'Then the list is sorted')))
  },
)

// S3's edit in the working tree: the scenario's whole block leaves the file, never committed.
Given('the scenario {string} is deleted from the file', function (this: ScenarioDriftWorld, id: string) {
  const text = featureFile(this)
  const start = text.indexOf(`  @scenario:${id}`)
  assert.ok(start >= 0, text)
  const next = text.indexOf('  @scenario:', start + 1)
  writeFeature(this, next < 0 ? text.slice(0, start) : text.slice(0, start) + text.slice(next))
})

// S4's base: the scenario carries no @wip tag, so the And step's tag is a new one.
Given(
  'a recorded base where {string} has the scenario {string} with no @wip tag',
  function (this: ScenarioDriftWorld, feature: string, id: string) {
    recordBase(this, feature, featureText(scenario(id, 'Then the list is empty')))
  },
)

// S4's edit in the working tree: one tag line joins the scenario's tags, never committed.
Given('the scenario {string} is now tagged {string}', function (this: ScenarioDriftWorld, id: string, tag: string) {
  const text = featureFile(this)
  const anchor = `  @scenario:${id}`
  assert.ok(text.includes(anchor), text)
  writeFeature(this, text.replace(anchor, `  ${tag}\n${anchor}`))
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
  // The section's own rows: on a wide screen the step detail column sits between them and the plan.
  return world.panel.textsIn('to-decide').slice(1)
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

// S3 and S4 name the item by scenario alone; the file is the one the base Given recorded.
const settledItemOf = async (world: ScenarioDriftWorld, id: string, reason: string): Promise<void> => {
  const rows = await settled(world)
  const [typeRow, ...others] = outOfSpecRows(rows)
  assert.ok(typeRow !== undefined && others.length === 0, JSON.stringify(rows))
  assert.deepEqual(rows.slice(typeRow - 1, typeRow + 2), [
    `Detected: ${world.feature}, scenario ${id}: ${reason}`,
    'Type: out_of_spec',
    'Step: Issue-level',
  ])
}

// S6..S8 (#259): a scenario whose one step carries a docstring, the lines written one per row between the fences.
const fence = '    """'

const docScenario = (id: string, lines: readonly string[]): string =>
  `\n  @scenario:${id}\n  Scenario: ${id} of the sample\n    Given a list\n${[fence, ...lines.map((line) => `    ${line}`), fence].join('\n')}\n`

const recordDocBase = (world: ScenarioDriftWorld, feature: string, id: string, lines: readonly string[], others: string[] = []): void => {
  recordBase(world, feature, featureText(docScenario(id, lines), ...others))
}

// The agent's edit in the working tree, not committed: the docstring of the scenario now holds these lines.
const setDocstring = (world: ScenarioDriftWorld, id: string, lines: readonly string[]): void => {
  const text = featureFile(world)
  const open = text.indexOf(`${fence}\n`, text.indexOf(`  @scenario:${id}`))
  assert.ok(open >= 0, text)
  const close = text.indexOf(`${fence}\n`, open + 1)
  assert.ok(close > open, text)
  writeFeature(world, `${text.slice(0, open + fence.length + 1)}${lines.map((line) => `    ${line}\n`).join('')}${text.slice(close)}`)
}

Given(
  'a recorded base where {string} has the scenario {string} with a docstring whose lines are {string} and {string}',
  function (this: ScenarioDriftWorld, feature: string, id: string, first: string, second: string) {
    recordDocBase(this, feature, id, [first, second])
  },
)

Given('the docstring of {string} now holds {string} and {string}', function (this: ScenarioDriftWorld, id: string, first: string, second: string) {
  setDocstring(this, id, [first, second])
})

Given(
  'a recorded base where {string} has the scenarios {string} and {string}, and the docstring of {string} does not hold {string}',
  function (this: ScenarioDriftWorld, feature: string, first: string, second: string, documented: string, absent: string) {
    assert.equal(documented, first)
    recordDocBase(this, feature, first, ['a plain line'], [scenario(second, 'Then the list is sorted')])
    assert.ok(!featureFile(this).includes(absent), `the recorded docstring holds ${absent}`)
  },
)

Given(
  'a recorded base where {string} has the scenario {string} with a docstring holding {string}',
  function (this: ScenarioDriftWorld, feature: string, id: string, line: string) {
    recordDocBase(this, feature, id, [line])
  },
)

// S7 and S8 replace the one line the base docstring holds.
Given('a line of the docstring of {string} is now {string}', function (this: ScenarioDriftWorld, id: string, line: string) {
  setDocstring(this, id, [line])
})

// S10: the base scenario leaves its file; two files of the diff gain it, one tagged and one not.
Given(
  '{string} gains {string} tagged {string} and {string} gains {string} untagged',
  function (this: ScenarioDriftWorld, tagged: string, id: string, tag: string, untagged: string, same: string) {
    assert.equal(id, same)
    // The shared base Given tags the scenario @wip, and a @wip base is never listed as disabled: the target ref moves
    // to an untagged copy of it first, so only the order-dependent copy tags can decide the outcome.
    const text = featureFile(this)
    const from = text.indexOf(`  @wip\n  @scenario:${id}\n`)
    assert.ok(from >= 0, text)
    writeFeature(this, text.replace(`  @wip\n  @scenario:${id}`, `  @scenario:${id}`))
    gitOk(this, 'commit', '-q', '-am', `untag ${id}`)
    gitOk(this, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    writeFeature(this, text.slice(0, from))
    writeText(this, tagged, `@feature:tagged\nFeature: A tagged copy\n${scenario(id, 'Then the list is empty', tag)}`)
    writeText(this, untagged, `@feature:untagged\nFeature: An untagged copy\n${scenario(id, 'Then the list is empty')}`)
    gitOk(this, 'add', '-A')
  },
)

Then('the To decide queue lists one out_of_spec item for scenario {string}', async function (this: ScenarioDriftWorld, id: string) {
  await settledItemOf(this, id, 'a step changed')
})

Then('the To decide queue lists no out_of_spec item for scenario {string}', async function (this: ScenarioDriftWorld, id: string) {
  const rows = await settled(this)
  assert.deepEqual(rows.filter((row) => row.includes(`scenario ${id}:`)), [], JSON.stringify(rows))
})

Then(
  'the To decide queue lists one out_of_spec item for scenario {string} saying it was deleted',
  async function (this: ScenarioDriftWorld, id: string) {
    await settledItemOf(this, id, 'was deleted')
  },
)

Then(
  'the To decide queue lists one out_of_spec item for scenario {string} saying it was disabled',
  async function (this: ScenarioDriftWorld, id: string) {
    await settledItemOf(this, id, 'was disabled')
  },
)
