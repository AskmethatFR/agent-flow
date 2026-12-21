import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Given, Then } from '@cucumber/cucumber'
import { decisionOf, stepOf, writeDecisions, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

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

Then('the {string} row shows {string}', function (this: PanelWorld, label: string, state: string): void {
  assert.equal(stateIn(this, label), state)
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
