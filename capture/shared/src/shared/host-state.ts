import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { attempt, inspectFolder, isMissing } from './confinement'
import type { Refuse, Rejected } from './confinement'

// The file agent-flow-plan binds the worktree to its issue in, and agent-flow-scope reads the issue from.
export const issueBindingFile = 'issue-binding'

// Capture host state (docs/technical/decisions/verified-facts.md S17): one folder per worktree under
// the home, outside the worktree, named by the sha256 of the worktree realpath and never by event
// text. Each folder of the chain is created 0700 when missing, and must be a real directory, not a
// link, whether it was there or not. Without create, nothing is created and a missing folder gives undefined.
const folderChain = (
  home: string,
  realWorktree: string,
  refuse: Refuse,
  create: boolean,
): string | Rejected | undefined => {
  if (!isAbsolute(home)) return refuse('home must be an absolute path')
  let folder: string
  try {
    folder = realpathSync(home)
  } catch {
    return refuse('home cannot be resolved')
  }
  const name = createHash('sha256').update(realWorktree).digest('hex')
  for (const segment of ['.local', 'state', 'agent-flow', 'worktrees', name]) {
    folder = join(folder, segment)
    if (create) attempt(() => mkdirSync(folder, { mode: 0o700 }))
    const refusal = inspectFolder(lstatSync, folder, segment, refuse)
    if (refusal !== undefined) return create || !isMissing(refusal) ? refusal : undefined
  }
  return folder
}

export const hostStateFolder = (home: string, realWorktree: string, refuse: Refuse): string | Rejected =>
  folderChain(home, realWorktree, refuse, true) as string | Rejected

// The folder for a reader that must create nothing: undefined when a folder of the chain is missing.
export const existingHostStateFolder = (
  home: string,
  realWorktree: string,
  refuse: Refuse,
): string | Rejected | undefined => folderChain(home, realWorktree, refuse, false)
