import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { createGhRunner, resolveGh, resolveOnPath } from './ci-status'
import { createGetSnapshot } from './get-snapshot'
import { createGitRunner } from './git-changes'

export type { AgentSource } from './agent-status'
export type { CiStatusRead, CiStatusSource, ExecFile } from './ci-status'
export type { GitChangesSource } from './git-changes'
export type { SnapshotReply, WorkspaceSource } from './get-snapshot'
export type { ReadIo } from './read-agent-flow-file'
export { readAgentFlowFile } from './read-agent-flow-file'
export { readSnapshotFiles } from './snapshot-inputs'
export { realPathOf } from './worktree-root'
export { createGetSnapshot, createGhRunner, createGitRunner, resolveOnPath }

export const getSnapshot = createGetSnapshot({
  io: fs,
  now: () => new Date(),
  ciStatus: createGhRunner(execFile, resolveGh(process.env)),
  home: homedir(),
  env: process.env,
  gitChanges: createGitRunner(execFile, resolveOnPath(process.env, 'git')),
})
