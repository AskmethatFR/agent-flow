import { z } from 'zod'
import { isPlanLess } from '@agent-flow/core/active-issues'
import type { ContractError } from '@agent-flow/core/contracts'
import { scopeRecordOf } from '@agent-flow/core/drift'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { OffsetMinutesAt, Snapshot, SnapshotFiles } from '@agent-flow/core/snapshot'
import { agentReadingOf, statusOfReading } from './agent-status'
import type { AgentReading, AgentSource } from './agent-status'
import { ciStatusErrorOf, ciStatusOf } from './ci-status'
import type { CiStatusRead, CiStatusSource } from './ci-status'
import type { GitBranchSource } from './git-branch'
import { gitChangesErrorOf } from './git-changes'
import type { GitChangesRead, GitChangesSource } from './git-changes'
import type { ReadIo } from './read-agent-flow-file'
import { readSnapshotFiles } from './snapshot-inputs'
import type { SnapshotInputFiles } from './snapshot-inputs'
import { realPathOf, worktreeRootOf } from './worktree-root'
import type { WorktreeBearing } from './worktree-root'

export type WorkspaceReading = WorktreeBearing

export type WorkspaceSource = {
  ref(workspaceId: string): { refresh(): Promise<WorkspaceReading | null | undefined> }
}

export type SnapshotReply =
  | { readonly kind: 'snapshot'; readonly snapshot: Snapshot }
  | { readonly kind: 'refused'; readonly reason: 'unknown-worktree' }

export type GetSnapshotDeps = {
  readonly io: ReadIo
  readonly now: () => Date
  readonly ciStatus: CiStatusSource
  // The home whose host state holds the capture record (verified-facts.md S17) and the answer record (drift-approval.md).
  readonly home: string
  // The environment that locates the operator's standard-steps.json (XDG_CONFIG_HOME); without it none is read.
  readonly env?: Readonly<Record<string, string | undefined>>
  // Lists the paths changed since the merge-base of HEAD and the recorded target ref, and the untracked ones; without it none is listed.
  readonly gitChanges?: GitChangesSource
  // Reads the checked-out branch of the worktree; without it the snapshot carries no branch.
  readonly gitBranch?: GitBranchSource
  // The host's offset from UTC in minutes at an instant; without it no journal entry shows a time.
  readonly offsetMinutesAt?: OffsetMinutesAt
}

export type TimelineRefetchOptions = {
  readonly direction?: 'tail' | 'before' | 'after'
  readonly limit?: number
}

export type TimelineEntry = {
  readonly item?: unknown
}

export type TimelineAgentSource = {
  ref(agentId: string): {
    readonly timeline: {
      refetch(options?: TimelineRefetchOptions): Promise<{ readonly entries?: readonly TimelineEntry[] }>
    }
  }
}

export type SnapshotAgentSource = AgentSource & Partial<TimelineAgentSource>

const TIMELINE_LIMIT = 200
const TIMELINE_TIMEOUT_MS = 2_000

const input = z.strictObject({ workspaceId: z.string().min(1).max(256) })

const refused: SnapshotReply = { kind: 'refused', reason: 'unknown-worktree' }

type Lookup = { readonly reading: WorkspaceReading | null | undefined }

const lookupOf = async (
  workspaces: WorkspaceSource,
  workspaceId: string,
): Promise<Lookup | null> => {
  try {
    return { reading: await workspaces.ref(workspaceId).refresh() }
  } catch {
    return null
  }
}

// Asked only once the host's run record names a target ref; a runner that throws or rejects reads as a git failure.
const gitChangesOf = async (source: GitChangesSource, worktree: string, target: string, base: string): Promise<GitChangesRead> => {
  try {
    return await source(worktree, target, base)
  } catch {
    return { unavailable: 'git-failed' }
  }
}

// A branch source that rejects or throws reads as no branch, never an error (S4).
const branchReadOf = async (
  source: GitBranchSource | undefined,
  worktree: string,
): Promise<string | null | undefined> => {
  if (source === undefined) return undefined
  try {
    return await source(worktree)
  } catch {
    return null
  }
}

// A host read the reply waits on gives nothing once `timeoutMs` passes: it counts as failed.
const withinBound = <T>(read: Promise<T>, timeoutMs: number): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), timeoutMs)
  })
  return Promise.race([read, late]).finally(() => clearTimeout(timer))
}

const entriesOf = (
  payload: { readonly entries?: readonly TimelineEntry[] } | undefined,
): readonly TimelineEntry[] | undefined => {
  if (payload === undefined) return undefined
  const { entries } = payload
  return Array.isArray(entries) ? entries : undefined
}

const timelineReadOf = async (
  agents: SnapshotAgentSource,
  id: string,
): Promise<readonly TimelineEntry[] | undefined> => {
  const ref = agents.ref
  if (ref === undefined) return undefined
  try {
    const payload = await withinBound(
      ref(id).timeline.refetch({ direction: 'tail', limit: TIMELINE_LIMIT }),
      TIMELINE_TIMEOUT_MS,
    )
    return entriesOf(payload)
  } catch {
    return undefined
  }
}

const agentIdOf = (reading: AgentReading): string | undefined => {
  if (!('agent' in reading)) return undefined
  const id = reading.agent?.id
  return typeof id === 'string' && id.length > 0 ? id : undefined
}

const timelineOf = async (
  agents: SnapshotAgentSource,
  reading: AgentReading,
): Promise<readonly TimelineEntry[] | undefined> => {
  const id = agentIdOf(reading)
  if (id === undefined) return undefined
  return timelineReadOf(agents, id)
}

const worktreeOf = async (
  io: ReadIo,
  workspaces: WorkspaceSource,
  workspaceId: string,
): Promise<string | null> => {
  const found = await lookupOf(workspaces, workspaceId)
  if (found === null) return null
  const worktreeRoot = worktreeRootOf(found.reading)
  if (worktreeRoot === null) return null
  return realPathOf(io, worktreeRoot)
}

const readChanges = (
  source: GitChangesSource | undefined,
  worktree: string,
  record: { readonly target: string; readonly base: string } | null,
): Promise<GitChangesRead> | null => {
  if (source === undefined || record === null) return null
  return gitChangesOf(source, worktree, record.target, record.base)
}

const gitFilesOf = (git: GitChangesRead | null): Partial<SnapshotFiles> => {
  if (git === null) return {}
  if ('changes' in git) {
    return { gitChanges: git.changes, untrackedChanges: git.untracked, featureDiff: git.features }
  }
  if ('baseLost' in git) return { baseLost: true }
  return {}
}

const filesOf = (
  inputs: SnapshotInputFiles,
  observed: readonly TimelineEntry[] | undefined,
  ci: CiStatusRead,
  git: GitChangesRead | null,
  worktreeBranch: string | null | undefined,
  offsetMinutesAt: OffsetMinutesAt | undefined,
): SnapshotFiles => ({
  ...inputs,
  ...(observed === undefined ? {} : { observed }),
  ...('status' in ci ? { ciStatus: ci.status } : {}),
  ...gitFilesOf(git),
  ...(worktreeBranch === undefined ? {} : { worktreeBranch }),
  ...(offsetMinutesAt === undefined ? {} : { offsetMinutesAt }),
})

const hostErrorsOf = (ci: CiStatusRead, git: GitChangesRead | null): ContractError[] => [
  ...('unavailable' in ci ? [ciStatusErrorOf(ci)] : []),
  ...gitErrorsOf(git),
]

// An unreadable git gives its own error; a failed .feature diff gives the features-only one, the changes still listed.
const gitErrorsOf = (git: GitChangesRead | null): ContractError[] => {
  if (git === null) return []
  if ('unavailable' in git) return [gitChangesErrorOf(git)]
  // A lost base is a queue item (S12), never an error.
  if ('baseLost' in git) return []
  return git.featureError === undefined ? [] : [git.featureError]
}

export const hostOffsetMinutesAt = (instant: number): number => 0 - new Date(instant).getTimezoneOffset()

export const createGetSnapshot =
  ({ io, now, ciStatus, home, env, gitChanges, gitBranch, offsetMinutesAt }: GetSnapshotDeps) =>
  async (
    request: unknown,
    workspaces: WorkspaceSource,
    agents: SnapshotAgentSource,
  ): Promise<SnapshotReply> => {
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused
    const realWorktree = await worktreeOf(io, workspaces, parsed.data.workspaceId)
    if (realWorktree === null) return refused
    const snapshotInputs = readSnapshotFiles({ io, home, env }, realWorktree)
    const { record } = scopeRecordOf(snapshotInputs.scopeRuns)
    const [agentReading, ci, git, worktreeBranch] = await Promise.all([
      agentReadingOf(agents, io, realWorktree),
      ciStatusOf(ciStatus, realWorktree),
      readChanges(gitChanges, realWorktree, record),
      branchReadOf(gitBranch, realWorktree),
    ])
    const observed = isPlanLess(snapshotInputs.plan) ? await timelineOf(agents, agentReading) : undefined
    const files = filesOf(snapshotInputs, observed, ci, git, worktreeBranch, offsetMinutesAt)
    const snapshot = buildSnapshot(files, now(), statusOfReading(agentReading))
    return {
      kind: 'snapshot',
      snapshot: { ...snapshot, errors: [...snapshot.errors, ...hostErrorsOf(ci, git)] },
    }
  }
