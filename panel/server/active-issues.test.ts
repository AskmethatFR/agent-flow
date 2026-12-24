import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginServerContext } from '@getpaseo/plugin/server'
import contribute from '../index.server'
import { getActiveIssuesRpc } from '../shared/active-issues-rpc'
import { registerActiveIssues } from './active-issues'

type Handler = (input: unknown, context: { paseo: { workspaces: unknown; agents: unknown } }) => Promise<unknown>

const noAgents = { list: async () => ({ entries: [] }), ref: () => ({}) }

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'panel-active-issues-')))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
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

const activeIssuesHandler = (): Handler => {
  const handler = registered().find(({ contract }) => contract === getActiveIssuesRpc)?.handler
  if (handler === undefined) throw new Error('getActiveIssuesRpc is not registered')
  return handler
}

const descriptorOf = (id: string, projectId: string, status: string, worktreeRoot: string) => ({
  id,
  name: `Name of ${id}`,
  projectId,
  status,
  project: { checkout: { worktreeRoot } },
})

describe('active issues registration', () => {
  it('serves getActiveIssuesRpc', () => {
    expect(registered().map(({ contract }) => contract)).toContain(getActiveIssuesRpc)
  })

  it('registers getActiveIssuesRpc on a server of its own', () => {
    const contracts: unknown[] = []
    registerActiveIssues({ handle: (contract: unknown) => contracts.push(contract) } as unknown as PluginServerContext)
    expect(contracts).toEqual([getActiveIssuesRpc])
  })

  it('refuses a workspace the host does not know', async () => {
    const workspaces = {
      ref: () => ({ refresh: async () => null }),
      list: async () => ({ entries: [] }),
    }
    const reply = await activeIssuesHandler()({ workspaceId: 'w1' }, { paseo: { workspaces, agents: noAgents } })
    expect(reply).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('serves a plain running agent as active work', async () => {
    const current = join(root, 'current')
    const plain = join(root, 'plain')
    mkdirSync(current, { recursive: true })
    mkdirSync(plain, { recursive: true })
    const workspaces = {
      ref: () => ({ refresh: async () => descriptorOf('w-current', 'project-current', 'running', current) }),
      list: async () => ({
        entries: [descriptorOf('w-plain', 'project-current', 'running', plain)],
      }),
    }
    const agents = {
      list: async () => ({
        entries: [
          {
            agent: { id: 'a-plain', status: 'running' },
            project: { checkout: { worktreeRoot: plain } },
          },
        ],
      }),
    }

    const reply = await activeIssuesHandler()(
      { workspaceId: 'w-current' },
      { paseo: { workspaces, agents } },
    )

    expect(reply).toMatchObject({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [
        {
          workspaceId: 'w-plain',
          label: 'Name of w-plain',
          snapshot: { issue: null, title: null },
        },
      ],
    })
  })

  it('serves the active issue snapshot of the worktree the host lists', async () => {
    const current = join(root, 'current')
    const visible = join(root, 'visible')
    for (const worktree of [current, visible]) mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
    writeFileSync(
      join(visible, '.agent-flow', 'plan.json'),
      JSON.stringify({
        issue: '#42',
        title: 'Active issue',
        steps: [
          {
            id: 's1',
            title: 'Implementation',
            role: 'dev-a',
            status: 'in_progress',
            origin: 'planned',
            startedAt: '2026-12-01T09:00:00.000Z',
            endedAt: null,
          },
        ],
      }),
    )
    const workspaces = {
      ref: () => ({ refresh: async () => descriptorOf('w-current', 'project-current', 'running', current) }),
      list: async () => ({
        entries: [descriptorOf('w-visible', 'project-current', 'running', visible)],
      }),
    }
    const reply = await activeIssuesHandler()(
      { workspaceId: 'w-current' },
      { paseo: { workspaces, agents: noAgents } },
    )
    expect(reply).toMatchObject({
      kind: 'active-issues',
      scope: 'current-project',
      entries: [{ workspaceId: 'w-visible', snapshot: { issue: '#42', title: 'Active issue' } }],
    })
  })
})
