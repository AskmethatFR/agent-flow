import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { attempt, inspectFolder } from './confinement'
import type { Refuse, Rejected } from './confinement'

// Capture host state (docs/technical/decisions/verified-facts.md S17): one folder per worktree under
// the home, outside the worktree, named by the sha256 of the worktree realpath and never by event
// text. Each folder of the chain is created 0700 when missing, and must be a real directory, not a
// link, whether it was there or not.
export const hostStateFolder = (home: string, realWorktree: string, refuse: Refuse): string | Rejected => {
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
    attempt(() => mkdirSync(folder, { mode: 0o700 }))
    const refusal = inspectFolder(lstatSync, folder, segment, refuse)
    if (refusal !== undefined) return refusal
  }
  return folder
}
