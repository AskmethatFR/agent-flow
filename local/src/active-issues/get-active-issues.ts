import { activeWorktreesOf, attentionOf, belongsToActiveProjectOf } from '@agent-flow/core/active-issues'
import type { IssueAttention, WorktreeCandidate } from '@agent-flow/core/active-issues'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { readAgentFlowFile, readSnapshotFiles, realPathOf } from '@agent-flow/daemon/snapshot'
import type { ReadIo } from '@agent-flow/daemon/snapshot'
import type { LocalWorktreeSource } from './source'
import { localWorktreeOf } from './worktrees'
import type { LocalWorktree, LocalWorktreeDescriptor } from './worktrees'

export type LocalActiveIssue = {
  readonly workspaceId: string
  readonly title: string | null
  readonly attention: IssueAttention
  readonly label?: string
}

export type LocalActiveIssuesReply =
  | {
      readonly kind: 'active-issues'
      readonly entries: readonly LocalActiveIssue[]
      readonly omittedActiveIssues: number
    }
  | { readonly kind: 'refused'; readonly reason: 'unknown-worktree' }

export type GetLocalActiveIssuesDeps = {
  readonly io: ReadIo
  readonly now: () => Date
  readonly home: string
  readonly env?: Readonly<Record<string, string | undefined>>
}

const refused: LocalActiveIssuesReply = { kind: 'refused', reason: 'unknown-worktree' }

type Candidate = WorktreeCandidate & {
  readonly workspaceId: string
  readonly realWorktree: string
}

const currentOf = async (source: LocalWorktreeSource): Promise<LocalWorktree | null> => {
  try {
    const descriptor = await source.current()
    return descriptor === null || descriptor === undefined ? null : localWorktreeOf(descriptor)
  } catch {
    return null
  }
}

const listedOf = async (
  source: LocalWorktreeSource,
  projectId: string,
): Promise<readonly LocalWorktreeDescriptor[] | null> => {
  try {
    const { entries } = await source.list(projectId)
    return entries
  } catch {
    return null
  }
}

function* candidatesOf(
  io: ReadIo,
  listed: readonly LocalWorktreeDescriptor[],
  projectId: string,
): Generator<Candidate> {
  for (const descriptor of listed) {
    const worktree = localWorktreeOf(descriptor)
    if (worktree === null) continue
    if (!belongsToActiveProjectOf({ projectId: worktree.projectId, hostStatus: worktree.status }, projectId)) continue
    const realWorktree = realPathOf(io, worktree.worktreeRoot)
    if (realWorktree === null) continue
    yield {
      workspaceId: worktree.workspaceId,
      projectId: worktree.projectId,
      hostStatus: worktree.status,
      realWorktree,
      plan: readAgentFlowFile(io, realWorktree, 'plan.json'),
    }
  }
}

const currentWorkspaceFallbackOf = (
  { io, now, home, env }: GetLocalActiveIssuesDeps,
  current: LocalWorktree,
  realWorktree: string,
): LocalActiveIssuesReply => {
  const snapshot = buildSnapshot(readSnapshotFiles({ io, home, env }, realWorktree), now())
  if (snapshot.issue === null) return { kind: 'active-issues', entries: [], omittedActiveIssues: 0 }
  return {
    kind: 'active-issues',
    entries: [
      {
        workspaceId: current.workspaceId,
        title: snapshot.title,
        attention: attentionOf({ hostStatus: current.status, snapshot }),
        label: 'Current workspace only',
      },
    ],
    omittedActiveIssues: 0,
  }
}

export const createGetActiveIssues =
  ({ io, now, home, env }: GetLocalActiveIssuesDeps) =>
  async (source: LocalWorktreeSource): Promise<LocalActiveIssuesReply> => {
    const current = await currentOf(source)
    if (current === null) return refused
    const { projectId } = current
    if (projectId.length === 0) return refused
    const realWorktree = realPathOf(io, current.worktreeRoot)
    if (realWorktree === null) return refused
    const listed = await listedOf(source, projectId)
    if (listed === null) return currentWorkspaceFallbackOf({ io, now, home, env }, current, realWorktree)
    const candidates = Array.from(candidatesOf(io, listed, projectId))
    const { kept, omitted } = activeWorktreesOf(candidates, projectId)
    const entries = kept.map(({ workspaceId, realWorktree, plan, hostStatus }) => {
      const snapshot = buildSnapshot(readSnapshotFiles({ io, home, env }, realWorktree, plan), now())
      return { workspaceId, title: snapshot.title, attention: attentionOf({ hostStatus, snapshot }) }
    })
    return { kind: 'active-issues', entries, omittedActiveIssues: omitted }
  }
