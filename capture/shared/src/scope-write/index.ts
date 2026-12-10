import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, fstatSync, fsyncSync, lstatSync, openSync, readSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { createInvokerMarker, createScopeWriter } from './scope-write'

export type { Invoker } from './scope-write'
export { isPmRole, namesScopeWriter, scopeRefusal } from './scope-rule'

const options = (cwd: string) => ({ cwd, maxBuffer: MAX_TEXT_LENGTH, timeout: 30_000 })
const gh = (args: string[], cwd: string): string => String(execFileSync('gh', args, options(cwd)))

const fileIo = { openSync, readSync, writeSync, fsyncSync, closeSync, renameSync, unlinkSync, temporaryName: randomUUID }

// Design section 6, row "issue body": fixed gh arguments, no shell, the issue number from the binding, stdout
// captured and bounded, a timeout. gh's own stderr reaches the operator's terminal (why gh failed, for example
// no auth); the issue body is on stdout and never does. gh picks the repository from the worktree's git remotes
// and from GH_REPO / GH_HOST of the inherited environment, so whoever controls those can point the read at another
// repository: accepted under Q1 (drift is made visible, a hostile agent is out of scope). The same holds for the
// pull request and repository reads, and for git's GIT_DIR: the record is checked by the detector, not trusted.
export const writeScope = createScopeWriter({
  ...fileIo,
  fstatSync,
  lstatSync,
  readIssue: (issue, cwd) => gh(['issue', 'view', issue, '--json', 'body'], cwd),
  // gh picks the pull request of the worktree's current branch; with none it fails, and the writer falls back.
  readPullRequest: (cwd) => gh(['pr', 'view', '--json', 'baseRefName'], cwd),
  readRepository: (cwd) => gh(['repo', 'view', '--json', 'defaultBranchRef'], cwd),
  readHead: (cwd) => String(execFileSync('git', ['rev-parse', '--verify', 'HEAD'], options(cwd))),
  now: () => new Date(),
})

export const markInvoker = createInvokerMarker(fileIo)
