import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import type { ContractError } from '@agent-flow/core/contracts'

export type ExecFileOptions = {
  readonly cwd: string
  readonly timeout: number
  readonly maxBuffer: number
  readonly encoding: 'utf8'
  readonly env: NodeJS.ProcessEnv
}

export type ExecFile = (
  file: string,
  args: readonly string[],
  options: ExecFileOptions,
  callback: (error: (Error & { code?: unknown }) | null, stdout: string, stderr?: string) => void,
) => unknown

export type CiStatusUnavailable = { readonly unavailable: 'gh-missing' | 'gh-failed' }

export type CiStatusRead = { readonly status: string } | { readonly noPullRequest: true } | CiStatusUnavailable

export type CiStatusSource = (worktree: string) => Promise<CiStatusRead>

const GH_ARGS = ['pr', 'view', '--json', 'headRefOid,statusCheckRollup'] as const
const GH_TIMEOUT_MS = 10_000
const NO_PULL_REQUEST = 'no pull requests found for branch'

const isNoPullRequest = (error: { code?: unknown }, stderr: string): boolean =>
  error.code === 1 && stderr.split('\n').some((line) => line.startsWith(NO_PULL_REQUEST))

const failureOf = (error: { code?: unknown }, stderr: string): CiStatusRead => {
  if (error.code === 'ENOENT') return { unavailable: 'gh-missing' }
  if (isNoPullRequest(error, stderr)) return { noPullRequest: true }
  return { unavailable: 'gh-failed' }
}

const runGh = (execFile: ExecFile, gh: string, options: ExecFileOptions): Promise<CiStatusRead> =>
  new Promise((resolve) => {
    try {
      execFile(gh, GH_ARGS, options, (error, stdout, stderr) => {
        resolve(error === null ? { status: stdout } : failureOf(error, stderr ?? ''))
      })
    } catch {
      resolve({ unavailable: 'gh-failed' })
    }
  })

const unavailableMessages: Record<CiStatusUnavailable['unavailable'], string> = {
  'gh-missing': 'gh is not installed',
  'gh-failed': 'cannot be read from gh',
}

export const ciStatusErrorOf = ({ unavailable }: CiStatusUnavailable): ContractError => ({
  file: 'ci-status',
  location: null,
  field: null,
  message: unavailableMessages[unavailable],
})

export const ciStatusOf = async (source: CiStatusSource, worktree: string): Promise<CiStatusRead> => {
  try {
    return await source(worktree)
  } catch {
    return { unavailable: 'gh-failed' }
  }
}

export const absolutePathEntries = (path: string | undefined): string[] =>
  // Stryker disable next-line StringLiteral: equivalent, any other fallback is one relative entry, which is dropped
  (path ?? '').split(delimiter).flatMap((entry) => (isAbsolute(entry) ? [entry] : []))

// Both calls may throw, the stat too when the file vanishes after its access check: either way it is no executable.
// The result is set in the try, not returned from the catch: a catch returning false has an equivalent mutant (an
// empty catch returns undefined, as falsy), and Stryker's next-line comment cannot reach the catch line alone.
const isExecutableFile = (path: string): boolean => {
  let executable = false
  try {
    accessSync(path, constants.X_OK)
    executable = statSync(path).isFile()
  } catch {}
  return executable
}

// The first executable of that name in an absolute PATH entry: a relative entry would resolve in the daemon's cwd.
export const resolveOnPath = (env: NodeJS.ProcessEnv, name: string): string | null => {
  for (const directory of absolutePathEntries(env.PATH)) {
    const candidate = join(directory, name)
    if (isExecutableFile(candidate)) return candidate
  }
  return null
}

export const resolveGh = (env: NodeJS.ProcessEnv): string | null => resolveOnPath(env, 'gh')

export const createGhRunner =
  (execFile: ExecFile, gh: string | null, env: NodeJS.ProcessEnv = process.env): CiStatusSource =>
  (worktree) =>
    gh === null
      ? Promise.resolve({ unavailable: 'gh-missing' })
      : runGh(execFile, gh, {
          cwd: worktree,
          timeout: GH_TIMEOUT_MS,
          maxBuffer: MAX_TEXT_LENGTH + 1,
          encoding: 'utf8',
          env: { ...env, PATH: absolutePathEntries(env.PATH).join(delimiter), GH_PROMPT_DISABLED: '1' },
        })
