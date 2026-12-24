import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createGhRunner, resolveGh, resolveOnPath } from './ci-status'
import { createGetSnapshot, hostOffsetMinutesAt } from './get-snapshot'
import type { SnapshotAgentSource, SnapshotReply, WorkspaceSource } from './get-snapshot'
import { createGitBranchRunner } from './git-branch'
import { createGitRunner } from './git-changes'
import { createObservationStore } from './observation-store'
import type { PermissionEvent } from './observation-store'

export type { AgentSource } from './agent-status'
export type { CiStatusRead, CiStatusSource, ExecFile } from './ci-status'
export type { GitBranchSource } from './git-branch'
export type { GitChangesSource } from './git-changes'
export type { SnapshotReply, WorkspaceSource } from './get-snapshot'
export type { ReadIo } from './read-agent-flow-file'
export { readAgentFlowFile } from './read-agent-flow-file'
export { readSnapshotFiles } from './snapshot-inputs'
export { realPathOf } from './worktree-root'
export { createGetSnapshot, createGhRunner, createGitBranchRunner, createGitRunner, hostOffsetMinutesAt, resolveOnPath }

const now = (): Date => new Date()

const git = resolveOnPath(process.env, 'git')
const readBranch = createGitBranchRunner(execFile, git)

// A plain directory that is not a git checkout has no branch to read, so no git process runs for it.
const gitBranch = (worktree: string): Promise<string | null> =>
  fs.existsSync(join(worktree, '.git')) ? readBranch(worktree) : Promise.resolve(null)

const snapshot = createGetSnapshot({
  io: fs,
  now,
  ciStatus: createGhRunner(execFile, resolveGh(process.env)),
  home: homedir(),
  env: process.env,
  gitChanges: createGitRunner(execFile, git),
  gitBranch,
  offsetMinutesAt: hostOffsetMinutesAt,
})

const observations = createObservationStore({ now })

export const getSnapshot = (
  request: unknown,
  workspaces: WorkspaceSource,
  agents: SnapshotAgentSource,
): Promise<SnapshotReply> => snapshot(request, workspaces, observations.observing(agents))

export const recordPermissionEvent = (event: PermissionEvent): void => {
  observations.recordPermissionEvent(event)
}
