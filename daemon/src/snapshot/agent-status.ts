import type { AgentStatusUnavailable } from '@agent-flow/core/snapshot'
import type { ReadIo } from './read-agent-flow-file'
import { realPathOf, worktreeRootOf } from './worktree-root'
import type { WorktreeBearing } from './worktree-root'

export type AgentListOptions = {
  sort: { key: 'updated_at'; direction: 'desc' }[]
  page: { limit: number }
}

export type AgentEntry = {
  // `id` is the agent id `agents.ref(id)` takes (spikes/paseo/server/read-agent-state.ts:38).
  readonly agent: {
    readonly id?: string
    readonly status?: string | null
  }
  readonly project?: WorktreeBearing['project']
}

export type AgentSource = {
  list(options: AgentListOptions): Promise<{ readonly entries: readonly AgentEntry[] }>
}

const AGENT_PAGE_LIMIT = 100

const hostError: AgentStatusUnavailable = { unavailable: 'host-error' }

const listOptions = (): AgentListOptions => ({
  sort: [{ key: 'updated_at', direction: 'desc' }],
  page: { limit: AGENT_PAGE_LIMIT },
})

const firstAgentOnWorktree = (
  entries: readonly AgentEntry[],
  io: ReadIo,
  realWorktree: string,
): AgentEntry['agent'] | undefined => {
  // The host may return more than the page asked for: each entry is a synchronous path read no timeout can cut.
  for (const entry of entries.slice(0, AGENT_PAGE_LIMIT)) {
    const root = worktreeRootOf(entry)
    if (root !== null && realPathOf(io, root) === realWorktree) return entry.agent
  }
  return undefined
}

// Rejects when the host cannot list its agents.
export const agentOnWorktree = async (
  agents: AgentSource,
  io: ReadIo,
  realWorktree: string,
): Promise<AgentEntry['agent'] | undefined> => {
  const { entries } = await agents.list(listOptions())
  return firstAgentOnWorktree(entries, io, realWorktree)
}

export type AgentReading =
  | { readonly agent: AgentEntry['agent'] | undefined }
  | AgentStatusUnavailable

export const agentReadingOf = async (
  agents: AgentSource,
  io: ReadIo,
  realWorktree: string,
): Promise<AgentReading> => {
  try {
    return { agent: await agentOnWorktree(agents, io, realWorktree) }
  } catch {
    return hostError
  }
}

export const statusOfReading = (
  reading: AgentReading,
): string | AgentStatusUnavailable | undefined => {
  if ('unavailable' in reading) return reading
  const status = reading.agent?.status
  return typeof status === 'string' ? status : undefined
}

export const agentStatusOf = async (
  agents: AgentSource,
  io: ReadIo,
  realWorktree: string,
): Promise<string | AgentStatusUnavailable | undefined> =>
  statusOfReading(await agentReadingOf(agents, io, realWorktree))
