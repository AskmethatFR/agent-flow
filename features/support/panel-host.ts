import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import { After } from '@cucumber/cucumber'
import type { PluginServerContext } from '@getpaseo/plugin/server'
import contribute from '../../panel/index.server.ts'
import { getActiveIssuesRpc } from '../../panel/shared/active-issues-rpc'
import { answerRequestRpc } from '../../panel/shared/answer-rpc.ts'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { renderPanel } from '../../panel/client/testing/render-panel.tsx'
import type { RenderedPanel } from '../../panel/client/testing/render-panel.tsx'

export type Handler = (input: unknown, context: { paseo: { workspaces: unknown; agents: unknown } }) => Promise<unknown>

export type PanelWorld = {
  root: string
  panel: RenderedPanel
  texts: string[]
  expectedStep: string
  expectedField: string
  now?: Date
  // The host lays the panel out compact, as on a phone screen.
  compact?: boolean
  agentStatus?: string
  snapshotReply?: unknown
  // What the daemon received from the panel's answer calls, and what it replies (answered and delivered by default).
  answers?: unknown[]
  answerReply?: unknown
  answerUnreachable?: boolean
  // The daemon records the answer and never replies, so the panel's send stays pending.
  answerPending?: boolean
  // The snapshot call fails as an unreachable server would.
  snapshotUnreachable?: boolean
  // Daemon handlers of the scenario's own, by RPC name, in place of the plugin's and the answer double.
  daemon?: Readonly<Record<string, Handler>>
  // The id the panel shows for each id a scenario names, when they differ (drift-approval: a computed drift id).
  itemIds?: ReadonlyMap<string, string>
}

export const itemIdOf = (world: PanelWorld, id: string): string => world.itemIds?.get(id) ?? id

const workspaceId = 'w1'

export const stepOf = (
  id: string,
  title: string,
  status = 'todo',
  startedAt: string | null = null,
  endedAt: string | null = null,
): Record<string, unknown> => ({
  id,
  title,
  role: 'dev-a',
  status,
  origin: 'planned',
  startedAt,
  endedAt,
})

export const writePlan = (world: PanelWorld, plan: Record<string, unknown>): void => {
  world.root = realpathSync(mkdtempSync(join(tmpdir(), 'plan-rail-')))
  mkdirSync(join(world.root, '.agent-flow'))
  writeFileSync(join(world.root, '.agent-flow', 'plan.json'), JSON.stringify(plan))
}

export const decisionOf = (
  step: string,
  title: string,
  why = `because ${title}`,
  rejected: readonly string[] = [],
  role = 'dev-a',
  confidence = 'high',
): Record<string, unknown> => ({
  at: '2026-10-22T10:00:00Z',
  step,
  role,
  kind: 'decision',
  title,
  why,
  rejected,
  confidence,
})

export const writeDecisions = (world: PanelWorld, lines: readonly Record<string, unknown>[]): void => {
  writeFileSync(
    join(world.root, '.agent-flow', 'decisions.jsonl'),
    lines.map((line) => JSON.stringify(line)).join('\n'),
  )
}

// A line is a request object, or raw text written as it is (a line that is not a request).
export const writeRequests = (world: PanelWorld, lines: readonly (Record<string, unknown> | string)[]): void => {
  writeFileSync(
    join(world.root, '.agent-flow', 'requests.jsonl'),
    lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n'),
  )
}

export const writeResponses = (world: PanelWorld, lines: readonly Record<string, unknown>[]): void => {
  writeFileSync(join(world.root, '.agent-flow', 'responses.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n'))
}

// The daemon double behind the panel's answer calls: it records each call and gives the scenario's reply.
const answerDaemon = (world: PanelWorld): Handler => async (input) => {
  world.answers = [...(world.answers ?? []), input]
  if (world.answerPending) return new Promise(() => {})
  if (world.answerUnreachable) throw new Error('the daemon did not answer')
  return world.answerReply ?? { kind: 'answered', delivered: true }
}

const hostInvoke = (world: PanelWorld) => {
  const handlers = new Map<string, Handler>()
  const listeners = new Map<string, (event: unknown) => void>()
  const server = {
    handle: (contract: { name: string }, registered: Handler) => {
      handlers.set(contract.name, registered)
    },
    on: (name: string, listener: (event: unknown) => void) => {
      listeners.set(name, listener)
      return () => {
        listeners.delete(name)
      }
    },
  } as unknown as PluginServerContext
  contribute(server)
  const workspaces = {
    ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot: world.root } } }) }),
  }
  const agents = {
    list: async () => ({
      entries:
        world.agentStatus === undefined
          ? []
          : [{ agent: { status: world.agentStatus }, project: { checkout: { worktreeRoot: world.root } } }],
    }),
  }
  handlers.set(answerRequestRpc.name, answerDaemon(world))
  handlers.set(getActiveIssuesRpc.name, async () => ({
    kind: 'active-issues',
    scope: 'current-project',
    entries: [],
    omittedActiveIssues: 0,
    attentionRefresh: 'poll',
  }))
  for (const [name, handler] of Object.entries(world.daemon ?? {})) handlers.set(name, handler)
  return async (method: string, input: unknown) => {
    if (method === getSnapshotRpc.name && world.snapshotUnreachable) throw new Error('the server did not answer')
    const handler = handlers.get(method)
    if (handler === undefined) throw new Error(`no handler for ${method}`)
    return handler(input, { paseo: { workspaces, agents } })
  }
}

type Invoke = (method: string, input: unknown) => Promise<unknown>

const openWith = async (world: PanelWorld, invoke: Invoke): Promise<void> => {
  if (world.now === undefined) mock.timers.enable({ apis: ['setTimeout'] })
  else mock.timers.enable({ apis: ['setTimeout', 'Date'], now: world.now })
  world.panel = await renderPanel(invoke, { workspaceId, compact: world.compact })
  world.texts = world.panel.texts()
}

export const openPanel = (world: PanelWorld): Promise<void> => openWith(world, hostInvoke(world))

export const pushWorkspaceChange = async (world: PanelWorld): Promise<void> => {
  await world.panel.notifyWorkspaceChange()
}

// The panel a step acts on: the one the scenario opened, else one opened now (drift-approval S3 never opens it).
export const openedPanel = async (world: PanelWorld): Promise<RenderedPanel> => {
  if (world.panel === undefined) await openPanel(world)
  return world.panel
}

export const openPanelOnReply = (world: PanelWorld, reply: unknown): Promise<void> => {
  const parsed = getSnapshotRpc.output.parse(reply)
  return openWith(world, async () => parsed)
}

export const selectStep = async (world: PanelWorld, rowText: string): Promise<void> => {
  await world.panel.press(rowText)
  world.texts = world.panel.texts()
}

After(async function (this: PanelWorld) {
  mock.timers.reset()
  await this.panel?.unmount()
  if (this.root) rmSync(this.root, { recursive: true, force: true })
})
