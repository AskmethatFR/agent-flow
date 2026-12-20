import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginServerContext } from '@getpaseo/plugin/server'
import contribute from '../index.server.ts'
import { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'
import { getRunningAgentsRpc, selectAgentRpc } from '../shared/agent-selection-rpc.ts'
import { answerRequestRpc } from '../shared/answer-rpc.ts'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'

type Handler = (input: unknown, context: { paseo: { workspaces: unknown; agents: unknown } }) => Promise<unknown>

const noAgents = { list: async () => ({ entries: [] }), ref: () => ({}) }

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'panel-answer-')))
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

const answerHandler = (): Handler => {
  const handler = registered().find(({ contract }) => contract === answerRequestRpc)?.handler
  if (handler === undefined) throw new Error('answerRequestRpc is not registered')
  return handler
}

describe('answer registration', () => {
  it('serves the snapshot, answer, active-issues and agent-selection RPCs', () => {
    expect(registered().map(({ contract }) => contract)).toEqual([
      getSnapshotRpc,
      answerRequestRpc,
      getActiveIssuesRpc,
      getRunningAgentsRpc,
      selectAgentRpc,
    ])
  })

  it('refuses an answer for a workspace the host does not know', async () => {
    const workspaces = { ref: () => ({ refresh: async () => null }) }
    const reply = await answerHandler()(
      { workspaceId: 'w1', requestId: 'r-1', answer: 'Use Postgres' },
      { paseo: { workspaces, agents: noAgents } },
    )
    expect(reply).toEqual({ kind: 'refused', reason: 'unknown-worktree' })
  })

  it('saves the answer in the worktree the host maps the workspace to', async () => {
    mkdirSync(join(root, '.agent-flow'))
    const workspaces = {
      ref: (workspaceId: string) => ({
        refresh: async () => (workspaceId === 'w1' ? { project: { checkout: { worktreeRoot: root } } } : null),
      }),
    }
    const reply = await answerHandler()(
      { workspaceId: 'w1', requestId: 'r-1', answer: 'Use Postgres' },
      { paseo: { workspaces, agents: noAgents } },
    )
    expect(reply).toEqual({ kind: 'answered', delivered: false })
    const line = JSON.parse(readFileSync(join(root, '.agent-flow', 'responses.jsonl'), 'utf8'))
    expect(line).toMatchObject({ id: 'r-1', answer: 'Use Postgres' })
  })
})
