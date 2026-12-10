import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, openSync, readSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { createScopeWriter } from './scope-write'

// Design section 6, row "issue body": fixed gh arguments, no shell, the issue number from the binding, stdout
// captured and bounded, a timeout. gh's own stderr reaches the operator's terminal (why gh failed, for example
// no auth); the issue body is on stdout and never does. gh picks the repository from the worktree's git remotes
// and from GH_REPO / GH_HOST of the inherited environment, so whoever controls those can point the read at another
// repository: accepted under Q1 (drift is made visible, a hostile agent is out of scope).
export const writeScope = createScopeWriter({
  openSync,
  readSync,
  writeSync,
  fsyncSync,
  closeSync,
  renameSync,
  unlinkSync,
  temporaryName: randomUUID,
  readIssue: (issue, cwd) =>
    String(execFileSync('gh', ['issue', 'view', issue, '--json', 'body'], { cwd, maxBuffer: MAX_TEXT_LENGTH, timeout: 30_000 })),
})
