import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { createGetActiveIssues } from './get-active-issues'
import { createLocalWorktreeSource } from './source'
import { localWorktreeOf } from './worktrees'

export type { GetLocalActiveIssuesDeps, LocalActiveIssue, LocalActiveIssuesReply } from './get-active-issues'
export type { LocalWorktreeSource } from './source'
export type { LocalWorktree, LocalWorktreeDescriptor } from './worktrees'
export { createGetActiveIssues, createLocalWorktreeSource, localWorktreeOf }

export const getActiveIssues = createGetActiveIssues({
  io: fs,
  now: () => new Date(),
  home: homedir(),
  env: process.env,
})
