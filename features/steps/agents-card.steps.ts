import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then } from '@cucumber/cucumber'
import { createGetSnapshot } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { decisionOf, stepOf, writeDecisions, writePlan, writeRequests, writeResponses } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'
import { passingCiOf } from './passing-ci'

const roleStep = (id: string, role: string, status = 'todo', title = `Step ${id}`): Record<string, unknown> => ({
  ...stepOf(id, title, status, status === 'todo' ? null : '2026-10-22T10:00:00Z', status === 'done' ? '2026-10-22T10:10:00Z' : null),
  role,
})

const writeRoles = (world: PanelWorld, steps: readonly Record<string, unknown>[]): void => {
  writePlan(world, { issue: '#371', title: 'Agents card', steps })
}

// Each row's texts, in order: its label, its state, then its model when one is declared.
const rowsOf = (world: PanelWorld): string[][] => world.panel.textGroupsIn('agent-row')

const rowIn = (world: PanelWorld, label: string): string[] => rowsOf(world).find(([row]) => row === label) ?? []

const stateIn = (world: PanelWorld, label: string): string | undefined => rowIn(world, label)[1]

// dev-a holds the step in progress; the other roles have not started.
const devAIsCurrent = (world: PanelWorld, status: string): void => {
  writeRoles(world, [
    roleStep('s1', 'dev-a', 'in_progress', 'Implement'),
    roleStep('s2', 'dev-b'),
    roleStep('s3', 'qa'),
    roleStep('s4', 'security'),
  ])
  world.agentStatus = status
}

Given('a plan whose steps carry the roles dev-a, dev-b, qa and security in that order', function (this: PanelWorld): void {
  writeRoles(this, ['dev-a', 'dev-b', 'qa', 'security'].map((role, index) => roleStep(`s${index + 1}`, role)))
})

Given('the current step belongs to dev-a and the host reports its agent running', function (this: PanelWorld): void {
  devAIsCurrent(this, 'running')
})

// The host statuses that read as each display state (core/src/agent-state).
const hostStatuses: Readonly<Record<string, string>> = { stopped: 'idle', unknown: 'paused' }

Given('the current step belongs to dev-a and the host state is {word}', function (this: PanelWorld, host: string): void {
  devAIsCurrent(this, hostStatuses[host] as string)
})

const qaStatuses: Readonly<Record<string, readonly string[]>> = {
  'all todo': ['todo', 'todo'],
  'all done': ['done', 'done'],
  'done and todo': ['done', 'todo'],
}

Given(
  'a role whose steps are {}, the step before its first step being titled {string}',
  function (this: PanelWorld, steps: string, title: string): void {
    const [first = 'todo', second = 'todo'] = qaStatuses[steps] ?? []
    writeRoles(this, [roleStep('s1', 'dev-a', 'done', title), roleStep('s2', 'qa', first), roleStep('s3', 'qa', second)])
  },
)

// dev-a and qa share the plan; each decision names its own role and, when given, its model.
const writeModels = (world: PanelWorld, decisions: readonly [string, string, string?][]): void => {
  writeRoles(world, [roleStep('s1', 'dev-a', 'done', 'Implement'), roleStep('s2', 'qa')])
  writeDecisions(
    world,
    decisions.map(([step, role, model]) => ({
      ...decisionOf(step, `Decision of ${role}`, undefined, [], role),
      ...(model === undefined ? {} : { model }),
    })),
  )
}

Given('dev-a declared the models {string} then {string} in its decisions', function (this: PanelWorld, first: string, last: string): void {
  writeModels(this, [
    ['s1', 'dev-a', first],
    ['s1', 'dev-a', last],
  ])
})

Given('no decision of qa declares a model', function (this: PanelWorld): void {
  writeModels(this, [
    ['s1', 'dev-a', 'opus'],
    ['s2', 'qa'],
  ])
})

// S7: a home that outlives the Given, so the panel's daemon confirms the fact lines against the
// capture record it holds; the feature's After hook removes it.
type LoopWorld = PanelWorld & { factsHome?: string }

After({ tags: '@feature:agents-card' }, function (this: LoopWorld) {
  if (this.factsHome !== undefined) rmSync(this.factsHome, { recursive: true, force: true })
})

// Every field verified-facts.schema.json requires; the instant carries milliseconds.
const failingRunOf = (at: string, test: string): string =>
  JSON.stringify({
    at,
    tool: 'vitest',
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    passed: 0,
    total: 1,
    failedSuites: 0,
    failures: [{ test, fingerprint: '0'.repeat(32) }],
  })

const runInstants = ['2026-10-22T10:10:00.000Z', '2026-10-22T10:20:00.000Z', '2026-10-22T10:30:00.000Z']

// Three captured runs on s1: one test fails them all (a loop), or each run fails another test.
const loopRuns: Readonly<Record<string, (index: number) => string>> = {
  'failing the same test 3 runs in a row': () => 'a.test.ts > loops',
  'not failing the same test 3 runs in a row': (index) => `a.test.ts > test ${index}`,
}

Given('the current step of dev-a is {} and the host reports it running', function (this: LoopWorld, loop: string): void {
  const testOf = loopRuns[loop]
  assert.ok(testOf !== undefined, `unknown loop ${loop} in the S7 Examples`)
  devAIsCurrent(this, 'running')
  const text = runInstants.map((at, index) => `${failingRunOf(at, testOf(index))}\n`).join('')
  writeFileSync(join(this.root, '.agent-flow', 'verified-facts.jsonl'), text)
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'agents-card-home-')))
  this.factsHome = home
  const record = join(
    home,
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(realpathSync(this.root)).digest('hex'),
    'verified-facts.jsonl',
  )
  mkdirSync(join(record, '..'), { recursive: true })
  writeFileSync(record, text)
  const getSnapshot = createGetSnapshot({ io: fs, now: () => new Date(), ciStatus: passingCiOf('678b2c7355d66c094c072c5dcc2cb8ec26d70c68'), home })
  const snapshot: Handler = (input, { paseo }) => getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
  this.daemon = { [getSnapshotRpc.name]: snapshot }
})

// Every field requests.schema.json requires; the instant carries milliseconds.
const devBRequestOf = (blocking: boolean): Record<string, unknown> => ({
  id: 'r1',
  at: '2026-10-22T10:30:00.000Z',
  step: 's2',
  role: 'dev-b',
  type: 'question',
  text: 'Which table?',
  blocking,
})

Given('dev-b has a blocking request that no answer has settled', function (this: PanelWorld): void {
  devAIsCurrent(this, 'running')
  writeRequests(this, [devBRequestOf(true)])
})

Given(
  'dev-b has a request that is {} and dev-b is the current agent, running',
  function (this: PanelWorld, kind: string): void {
    assert.ok(['blocking and answered', 'not blocking'].includes(kind), `unknown kind ${kind} in the S9 Examples`)
    writeRoles(this, [roleStep('s1', 'dev-a', 'done', 'Implement'), roleStep('s2', 'dev-b', 'in_progress', 'Review'), roleStep('s3', 'qa')])
    this.agentStatus = 'running'
    writeRequests(this, [devBRequestOf(kind === 'blocking and answered')])
    // Every field responses.schema.json requires.
    if (kind === 'blocking and answered') writeResponses(this, [{ id: 'r1', at: '2026-10-22T10:35:00.000Z', answer: 'orders' }])
  },
)

Given('a workspace with no readable plan', function (this: PanelWorld): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'agents-card-')))
  mkdirSync(join(this.root, '.agent-flow'))
})

Then(
  'the Agents card lists the rows {string}, {string}, {string}, {string} in that order',
  function (this: PanelWorld, first: string, second: string, third: string, fourth: string): void {
    assert.deepEqual(
      rowsOf(this).map(([label]) => label),
      [first, second, third, fourth],
    )
  },
)

Then('the {string} row shows {string} and no other row does', function (this: PanelWorld, label: string, state: string): void {
  const showing = rowsOf(this).filter(([, shown]) => shown === state)
  assert.deepEqual(showing.map(([row]) => row), [label])
})

Then('its row shows {string}', function (this: PanelWorld, state: string): void {
  assert.equal(stateIn(this, 'QA'), state)
})

// A loop text shows last on its row, any other text is the row's state.
const loopTexts: ReadonlySet<string> = new Set(['Looping', 'No loop'])

Then('the {string} row shows {string}', function (this: PanelWorld, label: string, state: string): void {
  if (loopTexts.has(state)) assert.equal(rowIn(this, label).at(-1), state, JSON.stringify(rowsOf(this)))
  else assert.equal(stateIn(this, label), state)
})

Then('the {string} row shows the model {string}', function (this: PanelWorld, label: string, model: string): void {
  assert.equal(rowIn(this, label)[2], model)
})

// Past its label and state, a row shows only its model.
Then('the {string} row shows no model text', function (this: PanelWorld, label: string): void {
  assert.equal(rowIn(this, label).length, 2, JSON.stringify(rowsOf(this)))
})

Then('the panel shows no Agents card', function (this: PanelWorld): void {
  assert.deepEqual(this.panel.textsIn('agents-card'), [])
  assert.ok(!this.texts.includes('Agents'), JSON.stringify(this.texts))
})
