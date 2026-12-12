import { delimiter } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import type { ContractError } from '@agent-flow/core/contracts'
import { GIT_CHANGES_FILE } from '@agent-flow/core/drift'
import { absolutePathEntries } from './ci-status'
import type { ExecFile } from './ci-status'

export type GitChangesUnavailable = { readonly unavailable: 'git-missing' | 'git-failed' }

export type GitChangesRead =
  | { readonly changes: string; readonly untracked: string }
  | { readonly baseLost: true }
  | GitChangesUnavailable

// The target is a ref name core validated from the host's run record (scope-record.ts), never one git config gives.
export type GitChangesSource = (worktree: string, target: string, base: string) => Promise<GitChangesRead>

const GIT_TIMEOUT_MS = 10_000

// Design section 6: fixed arguments, -z paths, no fsmonitor hook, external diff or textconv program, no optional
// lock on the agent's index. --merge-base diffs the worktree from merge-base(HEAD, target) (R-A, R-E); the full
// remote-tracking ref name is never shadowed by a local branch named like it.
const hardenedPrefix: readonly string[] = ['--no-optional-locks', '-c', 'core.fsmonitor=false']

const argsOf = (target: string): string[] => [
  ...hardenedPrefix,
  'diff',
  '--name-only',
  '-z',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  // A submodule whose commit moved is listed; its work tree is never inspected.
  '--ignore-submodules=dirty',
  '--merge-base',
  `refs/remotes/${target}`,
  '--',
]

const untrackedArgs: readonly string[] = [
  ...hardenedPrefix,
  'ls-files',
  '--others',
  '--exclude-standard',
  '-z',
  '--',
  // The host keeps its own state under .agent-flow/ in the worktree, and a target repo need not gitignore it.
  ':(exclude).agent-flow',
]

// Exit 0: the recorded base is an ancestor of HEAD; exit 1: it is not (a history rewrite). `base` is hex from the
// record (scope-record.ts), so it cannot read as an option.
const ancestorArgs = (base: string): readonly string[] => [...hardenedPrefix, 'merge-base', '--is-ancestor', base, 'HEAD']

const failureOf = (error: { code?: unknown }): GitChangesUnavailable =>
  ({ unavailable: error.code === 'ENOENT' ? 'git-missing' : 'git-failed' })

// shortcut: filter and diff attributes of the agent's repository still apply (design section 6, attribute
// isolation waits on a git-version spike); add it once the spike names the git versions that support it.
export const createGitRunner =
  (execFile: ExecFile, git: string | null, env: NodeJS.ProcessEnv = process.env): GitChangesSource =>
  (worktree, target, base) =>
    new Promise<GitChangesRead>((resolve) => {
      if (git === null) {
        resolve({ unavailable: 'git-missing' })
        return
      }
      const options = {
        cwd: worktree,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: MAX_TEXT_LENGTH,
        encoding: 'utf8' as const,
        // A minimal environment: no HOME, so no global git config, and no GIT_* variable the daemon inherited.
        // GIT_NO_LAZY_FETCH: a partial clone never fetches a missing object through the repository's transport config.
        // Accepted limit: with no HOME or XDG_CONFIG_HOME a user's global git ignore file is not honoured (design section 6).
        env: { PATH: absolutePathEntries(env.PATH).join(delimiter), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' },
      }
      const read = (
        args: readonly string[],
      ): Promise<{ readonly stdout: string } | (GitChangesUnavailable & { readonly exit?: unknown })> =>
        new Promise((resolveRead) => {
          try {
            execFile(git, args, options, (error, stdout) => {
              resolveRead(error === null ? { stdout } : { ...failureOf(error), exit: error.code })
            })
          } catch {
            resolveRead({ unavailable: 'git-failed' })
          }
        })
      Promise.all([read(argsOf(target)), read(untrackedArgs), read(ancestorArgs(base))]).then(([tracked, untracked, ancestor]) => {
        // A lost base wins over a failed diff: a rewritten branch may share no merge-base with the target, and the
        // diff has nothing to say then.
        if ('unavailable' in ancestor && ancestor.exit === 1) resolve({ baseLost: true })
        else if ('unavailable' in tracked) resolve({ unavailable: tracked.unavailable })
        else if ('unavailable' in untracked) resolve({ unavailable: untracked.unavailable })
        else if ('unavailable' in ancestor) resolve({ unavailable: ancestor.unavailable })
        else resolve({ changes: tracked.stdout, untracked: untracked.stdout })
      })
    })

const unavailableMessages: Record<GitChangesUnavailable['unavailable'], string> = {
  'git-missing': 'git is not installed',
  'git-failed': 'cannot be read from git',
}

// Fixed text: git's own message may echo a path, so it is never shown.
export const gitChangesErrorOf = ({ unavailable }: GitChangesUnavailable): ContractError => ({
  file: GIT_CHANGES_FILE,
  location: null,
  field: null,
  message: unavailableMessages[unavailable],
})
