import { z } from 'zod'
import type { ContractError } from '@agent-flow/core/contracts'
import { scopeRecordOf } from '@agent-flow/core/drift'
import { buildSnapshot, factEntriesOf } from '@agent-flow/core/snapshot'
import type { Snapshot } from '@agent-flow/core/snapshot'
import { agentStatusOf } from './agent-status'
import type { AgentSource } from './agent-status'
import { ciStatusErrorOf, ciStatusOf } from './ci-status'
import type { CiStatusSource } from './ci-status'
import { gitChangesErrorOf } from './git-changes'
import type { GitChangesRead, GitChangesSource } from './git-changes'
import { readAgentFlowFile, readAnswerRecord, readHostRecord, readScopeRuns, readStandardSteps } from './read-agent-flow-file'
import type { ReadIo } from './read-agent-flow-file'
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
}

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

// An unreadable git gives its own error; a failed .feature diff gives the features-only one, the changes still listed.
const gitErrorsOf = (git: GitChangesRead | null): ContractError[] => {
  if (git === null) return []
  if ('unavailable' in git) return [gitChangesErrorOf(git)]
  // A lost base is a queue item (S12), never an error.
  if ('baseLost' in git) return []
  return git.featureError === undefined ? [] : [git.featureError]
}

export const createGetSnapshot =
  ({ io, now, ciStatus, home, env, gitChanges }: GetSnapshotDeps) =>
  async (
    request: unknown,
    workspaces: WorkspaceSource,
    agents: AgentSource,
  ): Promise<SnapshotReply> => {
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused
    const { workspaceId } = parsed.data
    const found = await lookupOf(workspaces, workspaceId)
    if (found === null) return refused
    const worktreeRoot = worktreeRootOf(found.reading)
    if (worktreeRoot === null) return refused
    const realWorktree = realPathOf(io, worktreeRoot)
    if (realWorktree === null) return refused
    const plan = readAgentFlowFile(io, realWorktree, 'plan.json')
    const decisions = readAgentFlowFile(io, realWorktree, 'decisions.jsonl')
    const requests = readAgentFlowFile(io, realWorktree, 'requests.jsonl')
    const responses = readAgentFlowFile(io, realWorktree, 'responses.jsonl')
    const verifiedFacts = factEntriesOf(
      readAgentFlowFile(io, realWorktree, 'verified-facts.jsonl'),
      readHostRecord(io, home, realWorktree),
    )
    const scopeRuns = readScopeRuns(io, home, realWorktree)
    const { record } = scopeRecordOf(scopeRuns)
    const [agentStatus, ci, git] = await Promise.all([
      agentStatusOf(agents, io, realWorktree),
      ciStatusOf(ciStatus, realWorktree),
      record === null || gitChanges === undefined ? null : gitChangesOf(gitChanges, realWorktree, record.target, record.base),
    ])
    const files = {
      plan,
      decisions,
      verifiedFacts,
      unattachedEntries: verifiedFacts.unattached,
      requests,
      responses,
      answerRecord: readAnswerRecord(io, home, realWorktree),
      ...('status' in ci ? { ciStatus: ci.status } : {}),
      ...(env === undefined ? {} : { standardSteps: readStandardSteps(io, env, home, realWorktree) }),
      scopeRuns,
      scopeFile: readAgentFlowFile(io, realWorktree, 'scope.json'),
      ...(git !== null && 'changes' in git
        ? { gitChanges: git.changes, untrackedChanges: git.untracked, featureDiff: git.features }
        : {}),
      ...(git !== null && 'baseLost' in git ? { baseLost: true } : {}),
    }
    const snapshot = buildSnapshot(files, now(), agentStatus)
    const hostErrors = [
      ...('status' in ci ? [] : [ciStatusErrorOf(ci)]),
      ...gitErrorsOf(git),
    ]
    return { kind: 'snapshot', snapshot: { ...snapshot, errors: [...snapshot.errors, ...hostErrors] } }
  }
