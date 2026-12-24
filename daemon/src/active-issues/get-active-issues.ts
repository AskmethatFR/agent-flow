import { z } from 'zod'
import {
  activeWorktreesOf,
  attentionOf,
  attentionRefreshOf,
  belongsToActiveProjectOf,
  runningAgentChoiceOf,
} from '@agent-flow/core/active-issues'
import type { AttentionRefresh, IssueAttention, WorktreeCandidate } from '@agent-flow/core/active-issues'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { OffsetMinutesAt, Snapshot } from '@agent-flow/core/snapshot'
import { agentStatusOf } from '../snapshot/agent-status'
import type { AgentSource } from '../snapshot/agent-status'
import { readAgentFlowFile } from '../snapshot/read-agent-flow-file'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { readSnapshotFiles } from '../snapshot/snapshot-inputs'
import { realPathOf } from '../snapshot/worktree-root'
import { workspaceDescriptorOf } from './workspace-descriptor'
import type { ActiveIssueDescriptor } from './workspace-descriptor'

export type { ActiveIssueDescriptor } from './workspace-descriptor'

export type ActiveIssueListOptions = {
  readonly filter: { readonly projectId: string }
}

export type ActiveIssueSource = {
  ref(workspaceId: string): { refresh(): Promise<ActiveIssueDescriptor | null | undefined> }
  list(options: ActiveIssueListOptions): Promise<{ readonly entries: readonly ActiveIssueDescriptor[] }>
}

export type ActiveIssueEntry = {
  readonly workspaceId: string
  readonly snapshot: Snapshot
  readonly attention: IssueAttention
  readonly label?: string
}

export type ActiveIssuesScope = 'current-project' | 'current-workspace-only'

export type ActiveIssuesReply =
  | {
      readonly kind: 'active-issues'
      readonly scope: ActiveIssuesScope
      readonly entries: readonly ActiveIssueEntry[]
      readonly omittedActiveIssues: number
      readonly attentionRefresh: AttentionRefresh
    }
  | { readonly kind: 'refused'; readonly reason: 'unknown-worktree' }

export type GetActiveIssuesDeps = {
  readonly io: ReadIo
  readonly now: () => Date
  readonly home: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly clock?: () => number
  // The host's offset from UTC in minutes at an instant; without it no journal entry shows a time.
  readonly offsetMinutesAt?: OffsetMinutesAt
}

const input = z.strictObject({ workspaceId: z.string().min(1).max(256) })

const refused: ActiveIssuesReply = { kind: 'refused', reason: 'unknown-worktree' }

type Candidate = WorktreeCandidate & {
  readonly workspaceId: string
  readonly name?: string | undefined
  readonly title?: string | null | undefined
  readonly realWorktree: string
}

const lookupOf = async (source: ActiveIssueSource, workspaceId: string): Promise<ActiveIssueDescriptor | null> => {
  try {
    return (await source.ref(workspaceId).refresh()) ?? null
  } catch {
    return null
  }
}

const listedOf = async (
  source: ActiveIssueSource,
  projectId: string,
): Promise<readonly ActiveIssueDescriptor[] | null> => {
  try {
    const { entries } = await source.list({ filter: { projectId } })
    return entries
  } catch {
    return null
  }
}

const candidateOf = async (
  io: ReadIo,
  descriptor: ActiveIssueDescriptor,
  projectId: string,
  agents: AgentSource | undefined,
): Promise<Candidate | null> => {
  const projected = workspaceDescriptorOf(descriptor)
  if (projected === null) return null
  if (!belongsToActiveProjectOf({ projectId: projected.projectId, hostStatus: projected.status }, projectId)) return null
  const realWorktree = realPathOf(io, projected.worktreeRoot)
  if (realWorktree === null) return null
  const agentStatus = agents === undefined ? undefined : await agentStatusOf(agents, io, realWorktree)
  return {
    workspaceId: projected.workspaceId,
    name: projected.name,
    title: projected.title,
    projectId: projected.projectId,
    hostStatus: projected.status,
    agentStatus: typeof agentStatus === 'string' ? agentStatus : null,
    realWorktree,
    plan: readAgentFlowFile(io, realWorktree, 'plan.json'),
  }
}

const candidatesOf = async (
  io: ReadIo,
  listed: readonly ActiveIssueDescriptor[],
  projectId: string,
  agents: AgentSource | undefined,
): Promise<readonly Candidate[]> => {
  const candidates: Candidate[] = []
  for (const descriptor of listed) {
    const candidate = await candidateOf(io, descriptor, projectId, agents)
    if (candidate !== null) candidates.push(candidate)
  }
  return candidates
}

const currentWorkspaceFallbackOf = (
  { io, now, home, env, offsetMinutesAt }: GetActiveIssuesDeps,
  workspaceId: string,
  realWorktree: string,
  hostStatus: string,
  elapsed: () => number,
): ActiveIssuesReply => {
  const snapshot = buildSnapshot(
    { ...readSnapshotFiles({ io, home, env }, realWorktree), ...(offsetMinutesAt === undefined ? {} : { offsetMinutesAt }) },
    now(),
  )
  const attentionRefresh = attentionRefreshOf({ elapsedMs: elapsed(), omittedActiveIssues: 0 })
  if (snapshot.issue === null) {
    return {
      kind: 'active-issues',
      scope: 'current-workspace-only',
      entries: [],
      omittedActiveIssues: 0,
      attentionRefresh,
    }
  }
  return {
    kind: 'active-issues',
    scope: 'current-workspace-only',
    entries: [{ workspaceId, snapshot, attention: attentionOf({ hostStatus, snapshot }), label: 'Current workspace only' }],
    omittedActiveIssues: 0,
    attentionRefresh,
  }
}

export const createGetActiveIssues =
  ({ io, now, home, env, clock = Date.now, offsetMinutesAt }: GetActiveIssuesDeps) =>
  async (request: unknown, source: ActiveIssueSource, agents?: AgentSource): Promise<ActiveIssuesReply> => {
    const startedAt = clock()
    const elapsed = () => clock() - startedAt
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused
    const current = await lookupOf(source, parsed.data.workspaceId)
    if (current === null) return refused
    const projectedCurrent = workspaceDescriptorOf(current)
    if (projectedCurrent === null) return refused
    const { projectId, worktreeRoot } = projectedCurrent
    if (projectId.length === 0) return refused
    const realWorktree = realPathOf(io, worktreeRoot)
    if (realWorktree === null) return refused
    const listed = await listedOf(source, projectId)
    if (listed === null) {
      return currentWorkspaceFallbackOf(
        { io, now, home, env, ...(offsetMinutesAt === undefined ? {} : { offsetMinutesAt }) },
        parsed.data.workspaceId,
        realWorktree,
        projectedCurrent.status,
        elapsed,
      )
    }
    const candidates = await candidatesOf(io, listed, projectId, agents)
    const { kept, omitted } = activeWorktreesOf(candidates, projectId)
    const entries = kept.map(
      ({ workspaceId, name, title, projectId: candidateProjectId, realWorktree, plan, hostStatus, agentStatus }) => {
        const snapshot = buildSnapshot(
          { ...readSnapshotFiles({ io, home, env }, realWorktree, plan), ...(offsetMinutesAt === undefined ? {} : { offsetMinutesAt }) },
          now(),
        )
        const runningAgent = runningAgentChoiceOf(
          { workspaceId, name, title, projectId: candidateProjectId, agentStatus: agentStatus ?? '', plan },
          projectId,
        )
        return {
          workspaceId,
          snapshot,
          attention: attentionOf({ hostStatus, snapshot }),
          ...(runningAgent === null ? {} : { label: runningAgent.label }),
        }
      },
    )
    return {
      kind: 'active-issues',
      scope: 'current-project',
      entries,
      omittedActiveIssues: omitted,
      attentionRefresh: attentionRefreshOf({ elapsedMs: elapsed(), omittedActiveIssues: omitted }),
    }
  }
