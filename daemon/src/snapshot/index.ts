import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { createGhRunner, resolveGh, resolveOnPath } from './ci-status'
import { createGetSnapshot, hostOffsetMinutesAt } from './get-snapshot'
import type { SnapshotAgentSource, SnapshotReply, WorkspaceSource } from './get-snapshot'
import { createGitRunner } from './git-changes'
import { createObservationStore } from './observation-store'
import type { PermissionEvent } from './observation-store'

export type { AgentSource } from './agent-status'
export type { CiStatusRead, CiStatusSource, ExecFile } from './ci-status'
export type { GitChangesSource } from './git-changes'
export type { SnapshotReply, WorkspaceSource } from './get-snapshot'
export type { ReadIo } from './read-agent-flow-file'
export { readAgentFlowFile } from './read-agent-flow-file'
export { readSnapshotFiles } from './snapshot-inputs'
export { realPathOf } from './worktree-root'
export { createGetSnapshot, createGhRunner, createGitRunner, hostOffsetMinutesAt, resolveOnPath }

const now = (): Date => new Date()

const snapshot = createGetSnapshot({
  io: fs,
  now,
  ciStatus: createGhRunner(execFile, resolveGh(process.env)),
  home: homedir(),
  env: process.env,
  gitChanges: createGitRunner(execFile, resolveOnPath(process.env, 'git')),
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
