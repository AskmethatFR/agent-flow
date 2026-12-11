import type { ContractError } from '../contracts/contract-error'
import { readJsonl } from '../contracts/jsonl'
import type { JsonlContract, LocatedRecord } from '../contracts/jsonl'
import { validateScope } from '../contracts/scope'
import { unavailableErrors } from '../snapshot/agent-flow-file'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { digestOf } from './digest'
import type { DriftCandidate } from './drift-candidate'

// What the detector trusts of the writer runs in host state (scope-runs.md): the first run's base, an ancestry
// anchor only, and the target ref and scope entries of the last run.
// `scope` is the text of the last run, what the writer put in scope.json: the worktree copy is checked against it.
export type ScopeRecord = {
  readonly base: string
  readonly target: string
  readonly paths: readonly string[]
  readonly scope: string
}

export type ScopeRecordRead = { readonly record: ScopeRecord | null; readonly errors: readonly ContractError[] }

type ScopeRun = { readonly base: string; readonly target: string; readonly scope: string }

// A full object name, SHA-1 or SHA-256: the recorded base, which the detector may pass to git (design section 6,
// "base is only hex from the record"). The writer checks HEAD with it, this reader every recorded base.
export const COMMIT_PATTERN = '^(?:[0-9a-f]{40}|[0-9a-f]{64})$'

// The writer's branch filter, unanchored, not git's ref-name validation: letters, digits, _ . / - only, starting with
// a letter, digit or _, with no "..", no trailing "/" and no ".lock" ending. The branch name goes into the ref name
// the detector passes to git, so it can never read as an option.
export const BRANCH_NAME = String.raw`(?!.*\.\.)(?!.*\.lock$)\w[\w./-]*(?<!/)`

// Each line is validated again before it is trusted (scope-runs.md, Consequences): the base is only hex, and the
// target is a remote-tracking ref of origin under the writer's branch filter, so neither can read as a git option.
const scopeRunsContract: JsonlContract = {
  file: 'scope-runs',
  schema: {
    type: 'object',
    required: ['at', 'invoker', 'base', 'target', 'scope'],
    additionalProperties: false,
    properties: {
      at: { type: 'string' },
      invoker: { enum: ['pm', 'main'] },
      base: { type: 'string', pattern: COMMIT_PATTERN },
      target: { type: 'string', pattern: `^origin/${BRANCH_NAME}$` },
      scope: { type: 'string' },
    },
  },
  // The shortest line the writer appends: an empty at, a 40-digit base, the target origin/a and an empty scope.
  minimumRecordLength: 136,
  recordRule: (run) =>
    validateScope((run as ScopeRun).scope).accepted ? undefined : { path: ['scope'], message: 'is not a valid scope.json' },
}

export const scopeRecordOf = (file: AgentFlowFile): ScopeRecordRead => {
  if (typeof file !== 'string') return { record: null, errors: unavailableErrors(scopeRunsContract.file, file) }
  const { records, errors } = readJsonl(scopeRunsContract, file)
  if (errors.length > 0 || records.length === 0) return { record: null, errors }
  const first = (records[0] as LocatedRecord).record as ScopeRun
  const last = (records.at(-1) as LocatedRecord).record as ScopeRun
  const { paths } = JSON.parse(last.scope) as { paths: string[] }
  return { record: { base: first.base, target: last.target, paths, scope: last.scope }, errors: [] }
}

// The writer leaves an atomically replaced regular file within the read limit, so any other text, or a file the
// daemon cannot read as such (a link, a FIFO, a directory, too large), was made outside the writer. The recorded
// scope applies either way (design section 1, row 3); the item only tells the operator. A text's subject holds its
// digest, so acknowledging one edit does not hide the next; an unavailable file has one fixed subject. Only a missing
// file is exempt (the agent deleting it changes nothing the detector trusts).
export const scopeTamperOf = (record: ScopeRecord | null, worktreeCopy: AgentFlowFile | undefined): DriftCandidate[] => {
  if (record === null || worktreeCopy === undefined) return []
  if (typeof worktreeCopy === 'string' ? worktreeCopy === record.scope : worktreeCopy.unavailable === 'missing') return []
  // The decoder turns each invalid byte into U+FFFD, so two different byte strings could share one digest: such a
  // copy gets the fixed subject too.
  const digestible = typeof worktreeCopy === 'string' && !worktreeCopy.includes('\uFFFD')
  const subject = digestible ? `scope.json ${digestOf(worktreeCopy)}` : 'scope.json unavailable'
  return [{ kind: 'scope_tamper', subject, location: null, step: null, text: 'scope.json', options: ['Acknowledge'] }]
}
