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
  // `pendingPermissions` and `attentionReason` come from the host untrusted: core judges them before a wake.
  readonly agent: {
    readonly id?: string
    readonly status?: string | null
    readonly pendingPermissions?: unknown
    readonly attentionReason?: string | null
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
  for (const entry of entries) {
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

export const agentStatusOf = async (
  agents: AgentSource,
  io: ReadIo,
  realWorktree: string,
): Promise<string | AgentStatusUnavailable | undefined> => {
  try {
    const status = (await agentOnWorktree(agents, io, realWorktree))?.status
    return typeof status === 'string' ? status : undefined
  } catch {
    return hostError
  }
}
