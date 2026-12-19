import { z } from 'zod'
import {
  activeWorktreesOf,
  attentionOf,
  attentionRefreshOf,
  belongsToActiveProjectOf,
} from '@agent-flow/core/active-issues'
import type { AttentionRefresh, IssueAttention, WorktreeCandidate } from '@agent-flow/core/active-issues'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot } from '@agent-flow/core/snapshot'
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
}

const input = z.strictObject({ workspaceId: z.string().min(1).max(256) })

const refused: ActiveIssuesReply = { kind: 'refused', reason: 'unknown-worktree' }

type Candidate = WorktreeCandidate & {
  readonly workspaceId: string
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

function* candidatesOf(
  io: ReadIo,
  listed: readonly ActiveIssueDescriptor[],
  projectId: string,
): Generator<Candidate> {
  for (const descriptor of listed) {
    const projected = workspaceDescriptorOf(descriptor)
    if (projected === null) continue
    if (!belongsToActiveProjectOf({ projectId: projected.projectId, hostStatus: projected.status }, projectId)) continue
    const realWorktree = realPathOf(io, projected.worktreeRoot)
    if (realWorktree === null) continue
    yield {
      workspaceId: projected.workspaceId,
      projectId: projected.projectId,
      hostStatus: projected.status,
      realWorktree,
      plan: readAgentFlowFile(io, realWorktree, 'plan.json'),
    }
  }
}

const currentWorkspaceFallbackOf = (
  { io, now, home, env }: GetActiveIssuesDeps,
  workspaceId: string,
  realWorktree: string,
  hostStatus: string,
  elapsed: () => number,
): ActiveIssuesReply => {
  const snapshot = buildSnapshot(readSnapshotFiles({ io, home, env }, realWorktree), now())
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
  ({ io, now, home, env, clock = Date.now }: GetActiveIssuesDeps) =>
  async (request: unknown, source: ActiveIssueSource): Promise<ActiveIssuesReply> => {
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
        { io, now, home, env },
        parsed.data.workspaceId,
        realWorktree,
        projectedCurrent.status,
        elapsed,
      )
    }
    const candidates = Array.from(candidatesOf(io, listed, projectId))
    const { kept, omitted } = activeWorktreesOf(candidates, projectId)
    const entries = kept.map(({ workspaceId, realWorktree, plan, hostStatus }) => {
      const snapshot = buildSnapshot(readSnapshotFiles({ io, home, env }, realWorktree, plan), now())
      return { workspaceId, snapshot, attention: attentionOf({ hostStatus, snapshot }) }
    })
    return {
      kind: 'active-issues',
      scope: 'current-project',
      entries,
      omittedActiveIssues: omitted,
      attentionRefresh: attentionRefreshOf({ elapsedMs: elapsed(), omittedActiveIssues: omitted }),
    }
  }
