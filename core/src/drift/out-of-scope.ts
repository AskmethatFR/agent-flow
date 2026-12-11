import type { ContractError } from '../contracts/contract-error'
import { readJsonl } from '../contracts/jsonl'
import { responsesContract } from '../contracts/responses'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { digestOf } from './digest'
import type { DriftCandidate } from './drift-candidate'
import { inScope } from './scope-match'
import type { ScopeRecord } from './scope-record'

// The most paths read from one git output (design section 6, the file cap).
export const MAX_CHANGED_FILES = 1000

// The file every error about the paths git lists is reported under, in core and in the daemon's runner.
export const GIT_CHANGES_FILE = 'git-changes'

export type ChangedPaths = { readonly paths: readonly string[]; readonly errors: readonly ContractError[] }

// git -z ends each path with NUL: no quoting, a path may hold any other byte. The error names no path.
export const changedPathsOf = (output: string): ChangedPaths => {
  const paths = output.split('\0')
  paths.pop()
  if (paths.length <= MAX_CHANGED_FILES) return { paths, errors: [] }
  return {
    paths: paths.slice(0, MAX_CHANGED_FILES),
    errors: [
      {
        file: GIT_CHANGES_FILE,
        location: null,
        field: null,
        message: `lists more than ${MAX_CHANGED_FILES} files, only the first ${MAX_CHANGED_FILES} are read`,
      },
    ],
  }
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

// R-B: a lockfile is exempt when a manifest at or below its folder changed in scope; a workspace's manifest changes
// the root lockfile too.
const isExemptLockfile = (path: string, inScopeChanges: readonly string[]): boolean => {
  const folder = path.slice(0, path.lastIndexOf('/') + 1)
  return (
    nameOf(path) === 'package-lock.json' &&
    inScopeChanges.some((changed) => changed.startsWith(folder) && nameOf(changed) === 'package.json')
  )
}

// Each changed path outside the recorded scope is an issue-level item (Q8); its subject is the path.
export const outOfScopeOf = (paths: readonly string[], entries: readonly string[]): DriftCandidate[] => {
  const inScopeChanges = paths.filter((path) => inScope(entries, path))
  const inside = new Set(inScopeChanges)
  return paths
    .filter((path) => !inside.has(path) && !isExemptLockfile(path, inScopeChanges))
    .map((path) => ({ kind: 'out_of_scope', subject: path, location: null, step: null, text: path }))
}

export type OutOfScopeChanges = { readonly candidates: readonly DriftCandidate[]; readonly errors: readonly ContractError[] }

// The id of the out_of_scope item a path is listed under, the shape drift.ts builds for it (S13).
const itemIdOf = (path: string): string => `drift:out_of_scope:${digestOf(path)}`

// S13: the listed paths whose out_of_scope item the answer record holds an "Approve" answer for. The path is never
// read back from the id: a listed path is approved when the record holds an "Approve" line whose id is exactly the
// item the path digests to, so an approval drops a path and widens nothing. A record that is not text, or whose lines
// fail the responses contract, approves nothing (as in drift.ts).
export const approvedPathsOf = (answerRecord: AgentFlowFile | undefined, paths: readonly string[]): ReadonlySet<string> => {
  if (typeof answerRecord !== 'string') return new Set()
  const approvals = new Set(
    readJsonl(responsesContract, answerRecord)
      .records.filter(({ record }) => (record as { answer: string }).answer === 'Approve')
      .map(({ record }) => (record as { id: string }).id),
  )
  return new Set(paths.filter((path) => approvals.has(itemIdOf(path))))
}

// Without the host's record of a scope, or without the paths git listed, no path is out of scope. A path the answer
// record approved is filtered out before the scope matches, so an approval drops a path, never widens the recorded
// scope and never clears another kind of item (S13).
export const outOfScopeChangesOf = (
  record: ScopeRecord | null,
  gitChanges: string | undefined,
  untrackedChanges?: string,
  answerRecord?: AgentFlowFile,
): OutOfScopeChanges => {
  if (record === null || gitChanges === undefined) return { candidates: [], errors: [] }
  const tracked = changedPathsOf(gitChanges)
  const untracked = changedPathsOf(untrackedChanges ?? '')
  const changed = [...tracked.paths, ...untracked.paths]
  const approved = approvedPathsOf(answerRecord, changed)
  return {
    candidates: outOfScopeOf(changed.filter((path) => !approved.has(path)), record.paths),
    errors:
      tracked.errors.length > 0 && untracked.errors.length > 0 ? tracked.errors.slice(0, 1) : [...tracked.errors, ...untracked.errors],
  }
}
