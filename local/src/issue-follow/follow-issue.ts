import { belongsToActiveProjectOf } from '@agent-flow/core/active-issues'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot, SnapshotStep } from '@agent-flow/core/snapshot'
import { readSnapshotFiles, realPathOf } from '@agent-flow/daemon/snapshot'
import type { ReadIo } from '@agent-flow/daemon/snapshot'
import type { LocalWorktreeSource } from '../active-issues/source'
import { localWorktreeOf } from '../active-issues/worktrees'

export type IssueFollowStep = Pick<SnapshotStep, 'id' | 'title' | 'status' | 'timeSpent' | 'decisions'>

export type IssueFollowDetail = {
  readonly title: Snapshot['title']
  readonly steps: readonly IssueFollowStep[]
  readonly currentStepId: Snapshot['currentStepId']
  readonly errors: Snapshot['errors']
}

export type FollowIssueReply =
  | { readonly kind: 'issue-follow'; readonly detail: IssueFollowDetail }
  | { readonly kind: 'refused'; readonly reason: 'unknown-worktree' }

const refused: FollowIssueReply = { kind: 'refused', reason: 'unknown-worktree' }

export type FollowIssueDeps = {
  readonly io: ReadIo
  readonly now: () => Date
  readonly home: string
  readonly env?: Readonly<Record<string, string | undefined>>
}

export type FollowIssueRequest = {
  readonly workspaceId: string
}

export const createFollowIssue =
  ({ io, now, home, env }: FollowIssueDeps) =>
  async ({ workspaceId }: FollowIssueRequest, source: LocalWorktreeSource): Promise<FollowIssueReply> => {
    const current = await source.current()
    if (current === null || current === undefined) return refused
    const { entries } = await source.list(current.projectId)
    const selected = entries.find((descriptor) => descriptor.id === workspaceId)
    if (selected === undefined) return refused
    const worktree = localWorktreeOf(selected)
    if (worktree === null) return refused
    if (
      !belongsToActiveProjectOf({ projectId: worktree.projectId, hostStatus: worktree.status }, current.projectId)
    )
      return refused
    const realWorktree = realPathOf(io, worktree.worktreeRoot)
    if (realWorktree === null) return refused
    const snapshot = buildSnapshot(readSnapshotFiles({ io, home, env }, realWorktree), now())
    return {
      kind: 'issue-follow',
      detail: {
        title: snapshot.title,
        steps: snapshot.steps.map(({ id, title, status, timeSpent, decisions }) => ({
          id,
          title,
          status,
          timeSpent,
          decisions,
        })),
        currentStepId: snapshot.currentStepId,
        errors: snapshot.errors,
      },
    }
  }
