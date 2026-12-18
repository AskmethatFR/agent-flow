import { z } from 'zod'
import { activeWorktreesOf } from '@agent-flow/core/active-issues'
import type { WorktreeCandidate } from '@agent-flow/core/active-issues'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot } from '@agent-flow/core/snapshot'
import { readAgentFlowFile } from '../snapshot/read-agent-flow-file'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { readSnapshotFiles } from '../snapshot/snapshot-inputs'
import { realPathOf, worktreeRootOf } from '../snapshot/worktree-root'

export type ActiveIssueDescriptor = {
  readonly id: string
  readonly projectId: string
  readonly status: string
  readonly project?: {
    readonly checkout: { readonly worktreeRoot?: string | null }
  } | null
}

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
}

export type ActiveIssuesReply =
  | {
      readonly kind: 'active-issues'
      readonly entries: readonly ActiveIssueEntry[]
      readonly omittedActiveIssues: number
    }
  | { readonly kind: 'refused'; readonly reason: 'unknown-worktree' }

export type GetActiveIssuesDeps = {
  readonly io: ReadIo
  readonly now: () => Date
  readonly home: string
  readonly env?: Readonly<Record<string, string | undefined>>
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

function* candidatesOf(io: ReadIo, listed: readonly ActiveIssueDescriptor[]): Generator<Candidate> {
  for (const descriptor of listed) {
    const root = worktreeRootOf(descriptor)
    const realWorktree = root === null ? null : realPathOf(io, root)
    if (realWorktree === null) continue
    yield {
      workspaceId: descriptor.id,
      projectId: descriptor.projectId,
      hostStatus: descriptor.status,
      realWorktree,
      plan: readAgentFlowFile(io, realWorktree, 'plan.json'),
    }
  }
}

export const createGetActiveIssues =
  ({ io, now, home, env }: GetActiveIssuesDeps) =>
  async (request: unknown, source: ActiveIssueSource): Promise<ActiveIssuesReply> => {
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused
    const current = await lookupOf(source, parsed.data.workspaceId)
    if (current === null) return refused
    const { projectId } = current
    if (typeof projectId !== 'string' || projectId.length === 0) return refused
    const worktreeRoot = worktreeRootOf(current)
    if (worktreeRoot === null || realPathOf(io, worktreeRoot) === null) return refused
    const listed = await listedOf(source, projectId)
    if (listed === null) return { kind: 'active-issues', entries: [], omittedActiveIssues: 0 }
    const candidates = Array.from(candidatesOf(io, listed))
    const { kept, omitted } = activeWorktreesOf(candidates, projectId)
    const entries = kept.map(({ workspaceId, realWorktree }) => ({
      workspaceId,
      snapshot: buildSnapshot(readSnapshotFiles({ io, home, env }, realWorktree), now()),
    }))
    return { kind: 'active-issues', entries, omittedActiveIssues: omitted }
  }
