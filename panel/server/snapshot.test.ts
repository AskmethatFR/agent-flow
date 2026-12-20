import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginServerContext } from '@getpaseo/plugin/server'
import contribute from '../index.server.ts'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'
import { registerSnapshot } from './snapshot'

type Workspaces = { ref(workspaceId: string): { refresh(): Promise<unknown> } }
type Agents = { list(options: unknown): Promise<{ entries: unknown[] }> }
type Listener = (event: unknown) => void
type Handler = (
  input: unknown,
  context: { paseo: { workspaces: Workspaces; agents: Agents } },
) => Promise<unknown>

const noAgents: Agents = { list: async () => ({ entries: [] }) }

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'panel-snapshot-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const registeredServer = (): { handler: Handler; listeners: Map<string, Listener>; dispose: () => void } => {
  const registered: { contract: unknown; handler: Handler }[] = []
  const listeners = new Map<string, Listener>()
  const server = {
    handle: (contract: unknown, handler: Handler) => registered.push({ contract, handler }),
    on: (name: string, listener: Listener) => {
      listeners.set(name, listener)
      return () => {
        listeners.delete(name)
      }
    },
  } as unknown as PluginServerContext
  const dispose = contribute(server)
  // The full list of registered RPCs is pinned in answer.test.ts.
  const snapshot = registered.filter(({ contract }) => contract === getSnapshotRpc)
  expect(snapshot).toHaveLength(1)
  const first = snapshot[0]
  if (first === undefined) throw new Error('getSnapshotRpc is not registered')
  return { handler: first.handler, listeners, dispose }
}

const registeredHandler = (): Handler => registeredServer().handler

const worktreeWithPlan = (status: 'todo' | 'in_progress' = 'todo'): string => {
  mkdirSync(join(root, '.agent-flow'))
  writeFileSync(
    join(root, '.agent-flow', 'plan.json'),
    JSON.stringify({
      issue: '#18',
      title: 'Plan 18',
      steps: [
        {
          id: 's1',
          title: 'Implementation',
          role: 'dev-a',
          status,
          origin: 'planned',
          startedAt: status === 'todo' ? null : '2026-11-01T09:00:00.000Z',
          endedAt: null,
        },
      ],
    }),
  )
  return root
}

describe('snapshot registration', () => {
  it('registers the snapshot on a server of its own', () => {
    const contracts: unknown[] = []
    const listeners: string[] = []
    registerSnapshot({
      handle: (contract: unknown) => contracts.push(contract),
      on: (name: string) => {
        listeners.push(name)
        return () => {}
      },
    } as unknown as PluginServerContext)
    expect(contracts).toEqual([getSnapshotRpc])
    expect(listeners).toEqual(['agent.permission_requested', 'agent.permission_resolved'])
  })

  it('serves getSnapshotRpc and refuses a workspace the host does not know', async () => {
    const workspaces = { ref: () => ({ refresh: async () => null }) }
    const reply = await registeredHandler()(
      { workspaceId: 'w1' },
      { paseo: { workspaces, agents: noAgents } },
    )
    expect(reply).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('serves the plan of the worktree the host maps the workspace to', async () => {
    const worktreeRoot = worktreeWithPlan()
    const workspaces = {
      ref: (workspaceId: string) => ({
        refresh: async () => (workspaceId === 'w1' ? { project: { checkout: { worktreeRoot } } } : null),
      }),
    }
    const reply = await registeredHandler()(
      { workspaceId: 'w1' },
      { paseo: { workspaces, agents: noAgents } },
    )
    expect(reply).toMatchObject({ kind: 'snapshot', snapshot: { issue: '#18', title: 'Plan 18' } })
  })

  it('reports the host agent on the worktree through the agents the host provides', async () => {
    const worktreeRoot = worktreeWithPlan('in_progress')
    const workspaces = {
      ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot } } }) }),
    }
    const agents: Agents = {
      list: async () => ({
        entries: [{ agent: { status: 'running' }, project: { checkout: { worktreeRoot } } }],
      }),
    }
    const reply = await registeredHandler()({ workspaceId: 'w1' }, { paseo: { workspaces, agents } })
    expect(reply).toMatchObject({
      kind: 'snapshot',
      snapshot: { currentAgent: { role: 'dev-a', state: 'running' } },
    })
  })

  it('permission_lifecycle_reaches_the_snapshot', async () => {
    const { handler, listeners, dispose } = registeredServer()
    const requested = listeners.get('agent.permission_requested')
    const resolved = listeners.get('agent.permission_resolved')
    expect(typeof requested).toBe('function')
    expect(typeof resolved).toBe('function')
    if (typeof requested !== 'function' || typeof resolved !== 'function') {
      throw new Error('permission lifecycle listeners are not registered')
    }
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-01T10:00:00.000Z'))
    try {
      const worktreeRoot = root
      const workspaces: Workspaces = {
        ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot } } }) }),
      }
      const agents = {
        list: async () => ({
          entries: [
            {
              agent: { id: 'a1', status: 'running' },
              project: { checkout: { worktreeRoot } },
            },
          ],
        }),
        ref: () => ({
          timeline: {
            refetch: async () => ({
              entries: [
                {
                  item: {
                    type: 'tool_call',
                    callId: 'call-1',
                    name: 'Agent',
                    status: 'running',
                    detail: { type: 'sub_agent', subAgentType: 'agentic-team:dev-mid', description: 'Dev lane' },
                  },
                },
              ],
            }),
          },
        }),
      }
      const context = { paseo: { workspaces, agents: agents as unknown as Agents } }
      await handler({ workspaceId: 'w1' }, context)
      requested({
        agent: { id: 'a1', workspaceId: 'w1' },
        request: { id: 'perm-1', name: 'Bash', kind: 'tool', input: { command: 'sentinel-input' } },
      })
      vi.setSystemTime(new Date('2026-11-01T10:02:00.000Z'))
      resolved({
        agent: { id: 'a1', workspaceId: 'w1' },
        requestId: 'perm-1',
        resolution: { behavior: 'allow', message: 'sentinel-message' },
      })
      const reply = await handler({ workspaceId: 'w1' }, context)
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [
            {
              facts: [
                {
                  origin: 'observed',
                  source: 'agent.permission_resolved',
                  label: 'Permission Bash: allowed - 10:02 UTC',
                },
              ],
            },
          ],
        },
      })
      expect(JSON.stringify(reply)).not.toContain('sentinel')
    } finally {
      dispose()
      vi.useRealTimers()
    }
    expect(listeners.size).toBe(0)
  })
})
