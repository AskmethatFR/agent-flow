import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mock } from 'node:test'
import { act } from 'react'
import { Then, When } from '@cucumber/cucumber'
import plugin from '../../capture/opencode/src/step-timing/entry.ts'
import { openPanel, stepOf, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'
import { changeTodo } from './opencode-plugin'
import type { Todo } from './opencode-plugin'

type Callback = (event: unknown) => void
type PaseoWorld = PanelWorld & {
  todos: Todo[]
  hookNames: string[]
  fire: Callback
  sessionHooks: number
  before: string[]
}

// Paseo passes no AGENT_FLOW_WORKTREE: the worktree only comes from the context's location.
const openPaseoAgent = async (world: PaseoWorld): Promise<void> => {
  world.now = new Date('2026-12-24T12:00:00Z')
  writePlan(world, {
    issue: '#399',
    title: 'Paseo OpenCode capture',
    steps: [stepOf('Implementation', 'Implementation')],
  })
  world.todos = [{ content: 'Implementation', status: 'pending' }]
  world.hookNames = []
  world.fire = () => assert.fail('the Paseo location registered no execute.after hook')
  world.sessionHooks = 0
  await plugin.setup({
    location: { directory: world.root },
    tool: {
      hook: (name: string, callback: Callback) => {
        world.hookNames.push(name)
        if (name === 'execute.after') world.fire = callback
      },
    },
    session: {
      hook: () => {
        world.sessionHooks += 1
      },
    },
  } as never)
  await openPanel(world)
  await act(async () => {
    await Promise.resolve()
  })
  world.texts = world.panel.texts()
}

const pollOnce = async (world: PaseoWorld): Promise<void> => {
  await act(async () => {
    mock.timers.tick(2_000)
  })
  world.texts = world.panel.texts()
}

const assertRow = (world: PaseoWorld, title: string, status: string): void => {
  const at = world.texts.indexOf(title)
  assert.ok(at >= 0, `no row for "${title}" in ${JSON.stringify(world.texts)}`)
  assert.deepEqual(world.texts.slice(at, at + 2), [title, status])
}

const move = (world: PaseoWorld, title: string, status: Todo['status']): void =>
  changeTodo(world.fire, world.todos, title, status)

When(
  'a Paseo-launched OpenCode agent with a valid worktree plan moves {string} to in_progress',
  async function (this: PaseoWorld, title: string): Promise<void> {
    await openPaseoAgent(this)
    move(this, title, 'in_progress')
  },
)

// OpenCode todos go through in_progress before completed; the lifecycle refuses a finish on a todo step.
When(
  'a Paseo-launched OpenCode agent with a valid worktree plan moves {string} to completed',
  async function (this: PaseoWorld, title: string): Promise<void> {
    await openPaseoAgent(this)
    move(this, title, 'in_progress')
    move(this, title, 'completed')
  },
)

When(
  'a Paseo-launched OpenCode agent with a valid worktree plan finishes a turn without updating todos',
  async function (this: PaseoWorld): Promise<void> {
    await openPaseoAgent(this)
    this.before = this.texts
    this.fire({ tool: 'read', status: 'completed', sessionID: 'ses_bdd', input: { filePath: 'README.md' } })
  },
)

When(
  'the operator inspects a Paseo-launched OpenCode session after a todo reached the panel',
  async function (this: PaseoWorld): Promise<void> {
    await openPaseoAgent(this)
    move(this, 'Implementation', 'in_progress')
    await pollOnce(this)
    assertRow(this, 'Implementation', 'In progress')
  },
)

Then('the panel shows {string} as Current within one poll', async function (this: PaseoWorld, title: string): Promise<void> {
  await pollOnce(this)
  assertRow(this, title, 'In progress')
  assert.ok(this.texts.indexOf('Current') > this.texts.indexOf(title), JSON.stringify(this.texts))
})

Then('the panel shows {string} as Done within one poll', async function (this: PaseoWorld, title: string): Promise<void> {
  await pollOnce(this)
  assertRow(this, title, 'Done')
})

Then('the panel shows the same steps in the same states', async function (this: PaseoWorld): Promise<void> {
  await pollOnce(this)
  assertRow(this, 'Implementation', 'Upcoming')
  assert.deepEqual(this.texts, this.before)
})

Then(
  'the agent has no Agent Flow capture instruction, rule shim or plan-seed request',
  function (this: PaseoWorld): void {
    assert.deepEqual(this.hookNames, ['execute.after'])
    assert.equal(this.sessionHooks, 0)
    assert.deepEqual(readdirSync(this.root), ['.agent-flow'])
    assert.deepEqual(readdirSync(join(this.root, '.agent-flow')), ['plan.json'])
  },
)
