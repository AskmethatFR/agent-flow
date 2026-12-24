import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginServerContext } from '@getpaseo/plugin/server'
import contribute from '../index.server'
import { getRunningAgentsRpc, selectAgentRpc } from '../shared/agent-selection-rpc'
import { registerAgentSelection } from './agent-selection'

type Handler = (input: unknown, context: { paseo: { workspaces: unknown; agents: unknown } }) => Promise<unknown>

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'panel-agent-selection-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const worktreeOf = (name: string, plan?: unknown): string => {
  const worktree = join(root, name)
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  if (plan !== undefined) writeFileSync(join(worktree, '.agent-flow', 'plan.json'), JSON.stringify(plan))
  return worktree
}

const descriptorOf = (id: string, projectId: string, worktreeRoot: string) => ({
  id,
  name: `Name of ${id}`,
  projectId,
  status: 'running',
  project: { checkout: { worktreeRoot } },
})

const registered = (): { contract: unknown; handler: Handler }[] => {
  const handlers: { contract: unknown; handler: Handler }[] = []
  const server = {
    handle: (contract: unknown, handler: Handler) => handlers.push({ contract, handler }),
    on: () => () => {},
  } as unknown as PluginServerContext
  contribute(server)
  return handlers
}

const handlerOf = (contract: unknown): Handler => {
  const handler = registered().find((entry) => entry.contract === contract)?.handler
  if (handler === undefined) throw new Error('RPC is not registered')
  return handler
}

const plan = {
  issue: '#42',
  title: 'Plan',
  steps: [
    {
      id: 's1',
      title: 'Implementation',
      role: 'dev-a',
      status: 'in_progress',
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    },
  ],
}

describe('agent selection registration', () => {
  it('registers both agent selection RPCs on the plugin server', () => {
    const contracts = registered().map(({ contract }) => contract)

    expect(contracts).toContain(getRunningAgentsRpc)
    expect(contracts).toContain(selectAgentRpc)
  })

  it('registers both RPCs on a server of its own', () => {
    const contracts: unknown[] = []
    registerAgentSelection({
      handle: (contract: unknown) => contracts.push(contract),
    } as unknown as PluginServerContext)

    expect(contracts).toEqual([getRunningAgentsRpc, selectAgentRpc])
  })
})

describe('agent selection handlers', () => {
  const hostOf = () => {
    const current = worktreeOf('current')
    const running = worktreeOf('running')
    const initializing = worktreeOf('initializing')
    const idle = worktreeOf('idle')
    const planned = worktreeOf('planned', plan)
    const foreign = worktreeOf('foreign')
    const descriptors = new Map([
      ['w-current', descriptorOf('w-current', 'project-current', current)],
      ['w-running', descriptorOf('w-running', 'project-current', running)],
      ['w-initializing', descriptorOf('w-initializing', 'project-current', initializing)],
      ['w-idle', descriptorOf('w-idle', 'project-current', idle)],
      ['w-planned', descriptorOf('w-planned', 'project-current', planned)],
      ['w-foreign', descriptorOf('w-foreign', 'project-other', foreign)],
    ])
    const workspaces = {
      ref: (workspaceId: string) => ({ refresh: async () => descriptors.get(workspaceId) ?? null }),
      list: async () => ({ entries: [...descriptors.values()] }),
    }
    const agents = {
      list: async () => ({
        entries: [
          { agent: { status: 'running' }, project: { checkout: { worktreeRoot: running } } },
          { agent: { status: 'initializing' }, project: { checkout: { worktreeRoot: initializing } } },
          { agent: { status: 'idle' }, project: { checkout: { worktreeRoot: idle } } },
          { agent: { status: 'running' }, project: { checkout: { worktreeRoot: planned } } },
          { agent: { status: 'running' }, project: { checkout: { worktreeRoot: foreign } } },
        ],
      }),
    }
    return { workspaces, agents }
  }

  it('serves the eligible choices of the current project over the RPC', async () => {
    const { workspaces, agents } = hostOf()

    expect(
      await handlerOf(getRunningAgentsRpc)({ workspaceId: 'w-current' }, { paseo: { workspaces, agents } }),
    ).toEqual({
      kind: 'running-agents',
      choices: [
        { workspaceId: 'w-running', label: 'Name of w-running', state: 'running' },
        { workspaceId: 'w-initializing', label: 'Name of w-initializing', state: 'running' },
      ],
    })
  })

  it('serves a selected eligible agent and refuses an ineligible or unknown one', async () => {
    const { workspaces, agents } = hostOf()
    const select = handlerOf(selectAgentRpc)

    expect(
      await select(
        { workspaceId: 'w-current', chosenWorkspaceId: 'w-running' },
        { paseo: { workspaces, agents } },
      ),
    ).toEqual({
      kind: 'selected',
      selection: { workspaceId: 'w-running', label: 'Name of w-running', state: 'running' },
    })
    expect(
      await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w-idle' }, { paseo: { workspaces, agents } }),
    ).toEqual({ kind: 'refused', reason: 'ineligible-agent' })
    expect(
      await select({ workspaceId: 'w-current', chosenWorkspaceId: 'w-foreign' }, { paseo: { workspaces, agents } }),
    ).toEqual({ kind: 'refused', reason: 'ineligible-agent' })
    expect(
      await select({ workspaceId: 'w-current', chosenWorkspaceId: 'missing' }, { paseo: { workspaces, agents } }),
    ).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })
})
