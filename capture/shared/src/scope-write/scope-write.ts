import { join } from 'node:path'
import { validateScope } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { touchesOf } from '@agent-flow/core/drift'
import { replaceAtomically } from '../shared/atomic-write'
import type { ReplaceIo } from '../shared/atomic-write'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, isMissing, locateAgentFlow, readContractFile, refusalFor } from '../shared/confinement'
import type { ReadIo, Rejected } from '../shared/confinement'
import { hostStateFolder, issueBindingFile } from '../shared/host-state'

// The invoker the Claude Code hook observed and marked for the next run (docs/technical/decisions/scope-runs.md).
export type Invoker = 'pm' | 'main'

// Host-state files (scope-runs.md): the hook's mark for the next run, and one line per run.
export const invokerMarkFile = 'scope-invoker'
export const scopeRunsFile = 'scope-runs.jsonl'

// readIssue, readPullRequest and readRepository run gh, readHead runs git, each with fixed arguments in the worktree,
// and return what it printed.
export type ScopeWriterIo = ReplaceIo &
  ReadIo &
  AppendIo & {
    readonly readIssue: (issue: string, cwd: string) => string
    readonly readHead: (cwd: string) => string
    readonly readPullRequest: (cwd: string) => string
    readonly readRepository: (cwd: string) => string
    readonly now: () => Date
  }

const refuse = refusalFor('scope.json')
const refuseBinding = refusalFor(issueBindingFile)
const refuseIssue = refusalFor('issue')
const unreadIssue = refuseIssue('cannot be read')
const refuseMark = refusalFor(invokerMarkFile)
const refuseRuns = refusalFor(scopeRunsFile)
const notARun = refuseRuns('holds a line that is not a scope run')
const unreadHead = refusalFor('HEAD')('cannot be read')
const refuseTarget = refusalFor('target ref')
const unreadTarget = refuseTarget('cannot be read')
const filteredTarget = refuseTarget('names a branch the filter refuses')

// A full object name, SHA-1 or SHA-256: the recorded base the detector passes to git (design section 6, "base is
// only hex from the record").
const commitPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
// A filter, not git's ref-name validation: letters, digits, _ . / - only, starting with a letter, digit or _, with
// no "..", no trailing "/" and no ".lock" ending. The branch name goes into a ref name the detector passes to git.
const branchPattern = /^(?!.*\.\.)(?!.*\.lock$)\w[\w./-]*(?<!\/)$/
// A mark older than this was left by a call that never ran the writer (a grep naming it, a denied call); one newer
// than the run's clock by more than the skew is no mark of this run.
const markLifetimeMs = 30_000
const markSkewMs = 2_000

// One mark, one run: the mark is removed before anything else is read, so it never serves a second run, and a
// mark the hook made more than markLifetimeMs before the run is refused.
const consumeMark = (io: ScopeWriterIo, folder: string): Invoker | Rejected => {
  const path = join(folder, invokerMarkFile)
  const mark = readContractFile(io, path, refuseMark)
  if ('accepted' in mark) return mark
  try {
    io.unlinkSync(path)
  } catch {
    return refuseMark('cannot be removed')
  }
  const age = io.now().getTime() - mark.mtimeMs
  if (age > markLifetimeMs || age < -markSkewMs) return refuseMark('is stale')
  return mark.text === 'pm' || mark.text === 'main' ? mark.text : refuseMark('is not an invoker')
}

// The issue number comes from the binding agent-flow-plan wrote in host state, never from an argument
// (docs/technical/design/drift-detection.md section 6, row "issue body"); it is the only variable gh argument.
const boundIssue = (io: ReadIo, folder: string): string | Rejected => {
  const binding = readContractFile(io, join(folder, issueBindingFile), refuseBinding)
  if ('accepted' in binding) return binding
  // One limit for the issue number: the scope contract's own `issue` pattern (scope.schema.json), checked before gh runs.
  const asScope = `{"issue":${JSON.stringify(`#${binding.text}`)},"paths":[]}`
  return validateScope(asScope).accepted ? binding.text : refuseBinding('is not an issue number')
}

// gh's failure text and its output never reach the refusal: only "cannot be read".
const bodyOf = (io: ScopeWriterIo, issue: string, cwd: string): string | Rejected => {
  try {
    const { body } = JSON.parse(io.readIssue(issue, cwd)) as { body: unknown }
    return typeof body === 'string' ? body : unreadIssue
  } catch {
    return unreadIssue
  }
}

const headOf = (io: ScopeWriterIo, cwd: string): string | Rejected => {
  try {
    const head = io.readHead(cwd).trimEnd()
    return commitPattern.test(head) ? head : unreadHead
  } catch {
    return unreadHead
  }
}

type GhReply = { readonly baseRefName: unknown; readonly defaultBranchRef: { readonly name: unknown } }

// The branch name pick takes from gh's JSON reply; undefined when gh fails or names no branch (no text, or an empty
// one); a refusal for a name the filter refuses, which is never replaced by another branch.
const branchOf = (read: () => string, pick: (reply: GhReply) => unknown): string | Rejected | undefined => {
  let name: unknown
  try {
    name = pick(JSON.parse(read()) as GhReply)
  } catch {}
  if (typeof name !== 'string' || name === '') return undefined
  return branchPattern.test(name) ? name : filteredTarget
}

// Ruling R-E: the remote-tracking ref of the pull request's base branch. With no pull request yet, the repository's
// default branch, the base a new pull request gets (the open point of #224, scope-runs.md). The fallback is taken
// only when the pull request read fails or names no branch.
const targetOf = (io: ScopeWriterIo, cwd: string): string | Rejected => {
  const branch =
    branchOf(() => io.readPullRequest(cwd), (reply) => reply.baseRefName) ??
    branchOf(() => io.readRepository(cwd), (reply) => reply.defaultBranchRef.name)
  if (branch === undefined) return unreadTarget
  return typeof branch === 'string' ? `origin/${branch}` : branch
}

// Ruling R-A: the first run's base, read from the first line, is kept by every later run; undefined before any run.
const recordedBaseOf = (io: ScopeWriterIo, path: string): string | Rejected | undefined => {
  const runs = readContractFile(io, path, refuseRuns)
  if ('accepted' in runs) return isMissing(runs) ? undefined : runs
  try {
    const { base } = JSON.parse(runs.text.split('\n')[0] as string) as { base: unknown }
    if (typeof base === 'string' && commitPattern.test(base)) return base
  } catch {}
  return notARun
}

// The confined writer of scope.json (docs/technical/decisions/scope-origin.md): it reads the bound issue's
// "## Touches" itself, validates the entries against the scope contract, records the run in host state
// (scope-runs.md) and then replaces scope.json atomically: scope.json never holds a scope no run recorded.
export function createScopeWriter(io: ScopeWriterIo): (home: string, worktree: string) => ValidationResult {
  return function writeScope(home, worktree) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const folder = hostStateFolder(home, confined.realWorktree, refuse)
    if (typeof folder !== 'string') return folder
    const invoker = consumeMark(io, folder)
    if (typeof invoker !== 'string') return invoker
    const issue = boundIssue(io, folder)
    if (typeof issue !== 'string') return issue
    const body = bodyOf(io, issue, confined.realWorktree)
    if (typeof body !== 'string') return body
    const touches = touchesOf(body)
    if ('refused' in touches) return refuseIssue(touches.refused)
    const text = `${JSON.stringify({ issue: `#${issue}`, paths: touches.paths }, null, 2)}\n`
    const valid = validateScope(text)
    if (!valid.accepted) return valid
    const target = targetOf(io, confined.realWorktree)
    if (typeof target !== 'string') return target
    const runs = join(folder, scopeRunsFile)
    // HEAD is read on the first run only: later runs keep the first run's base.
    const base = recordedBaseOf(io, runs) ?? headOf(io, confined.realWorktree)
    if (typeof base !== 'string') return base
    const run = JSON.stringify({ at: io.now().toISOString(), invoker, base, target, scope: text })
    // shortcut: a run that starts between another run's read and append keeps the base it read; runs are rare.
    const recorded = appendLine(io, folder, runs, run, refuseRuns, { mode: 0o600 })
    if (!recorded.accepted) return recorded
    return replaceAtomically(io, confined.directory, join(confined.directory, 'scope.json'), text, 0o666)
  }
}

// What the Claude Code hook calls when its guard allows a writer run: it marks the invoker it observed in the host
// state of the session's worktree, readable by its owner only, for the run to record.
export const createInvokerMarker =
  (io: ReplaceIo) =>
  (home: string, worktree: string, invoker: Invoker): ValidationResult => {
    const located = locateAgentFlow(worktree, refuseMark)
    if (!('directory' in located)) return located
    const folder = hostStateFolder(home, located.realWorktree, refuseMark)
    if (typeof folder !== 'string') return folder
    return replaceAtomically(io, folder, join(folder, invokerMarkFile), invoker, 0o600)
  }
