import { delimiter } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { absolutePathEntries } from './ci-status'
import type { ExecFile } from './ci-status'

// The branch the worktree's HEAD points to, or null when git cannot name one (detached, missing, failed).
export type GitBranchSource = (worktree: string) => Promise<string | null>

const GIT_TIMEOUT_MS = 10_000
const hardenedPrefix: readonly string[] = ['--no-optional-locks', '-c', 'core.fsmonitor=false']
const branchArgs: readonly string[] = [...hardenedPrefix, 'symbolic-ref', '--short', 'HEAD']

const branchLineOf = (stdout: string): string | null => {
  const line = stdout.split('\n', 1)[0] ?? ''
  const branch = line.endsWith('\r') ? line.slice(0, -1) : line
  return branch === '' ? null : branch
}

// Any git failure, a missing binary, a timeout or a detached checkout reads as no branch: never an error.
export const createGitBranchRunner =
  (execFile: ExecFile, git: string | null, env: NodeJS.ProcessEnv = process.env): GitBranchSource =>
  (worktree) => {
    if (git === null) return Promise.resolve(null)
    return new Promise<string | null>((resolve) => {
      const options = {
        cwd: worktree,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: MAX_TEXT_LENGTH,
        encoding: 'utf8' as const,
        // A minimal environment: no HOME, so no global git config, and no GIT_* variable the daemon inherited.
        env: { PATH: absolutePathEntries(env.PATH).join(delimiter), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
      }
      try {
        execFile(git, branchArgs, options, (error, stdout) => {
          resolve(error === null ? branchLineOf(stdout) : null)
        })
      } catch {
        resolve(null)
      }
    })
  }
