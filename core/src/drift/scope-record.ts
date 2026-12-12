import type { ContractError } from '../contracts/contract-error'
import { readJsonl } from '../contracts/jsonl'
import type { JsonlContract, LocatedRecord } from '../contracts/jsonl'
import { responsesContract } from '../contracts/responses'
import { validateScope } from '../contracts/scope'
import { unavailableErrors } from '../snapshot/agent-flow-file'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { digestOf } from './digest'
import { driftIdOf } from './drift'
import type { DriftCandidate } from './drift-candidate'

// What the detector trusts of the writer runs in host state (scope-runs.md): the first run's base, an ancestry
// anchor only, the target ref of the last run, and the scope entries in force (`paths`).
// `scope` is the text of the last run, what the writer put in scope.json: the worktree copy is checked against it.
// `widening` holds the offers of the last run's entries still out of scope until the host's answer record approves
// them (S9, S17): the entry, and the subject its drift id is the digest of.
export type Widening = { readonly entry: string; readonly subject: string }

export type ScopeRecord = {
  readonly base: string
  readonly target: string
  readonly paths: readonly string[]
  readonly scope: string
  readonly widening: readonly Widening[]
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

// Only an Approve answer in the daemon's answer record widens (design section 1 rule 2): a Reject clears the item and
// keeps the entry out; a line of the agent-writable responses.jsonl is never passed here. A subject driftIdOf refuses
// has the id null, which no answer holds.
const approvedIdsOf = (answerRecord: AgentFlowFile | undefined): ReadonlySet<string | null> =>
  typeof answerRecord === 'string'
    ? new Set(
        readJsonl(responsesContract, answerRecord)
          .records.map(({ record }) => record as { id: string; answer: string })
          .filter(({ answer }) => answer === 'Approve')
          .map(({ id }) => id),
      )
    : new Set()

type InForce = { readonly issue: string; readonly paths: readonly string[]; readonly widening: readonly Widening[] }

const scopeOf = (located: LocatedRecord): { issue: string; paths: string[] } =>
  JSON.parse((located.record as ScopeRun).scope) as { issue: string; paths: string[] }

// One later run: an entry already in force stays; a new entry continues the offer the run before made of it, or this
// run offers it, under a subject naming the issue and this run's line. An approval answers that one offer: a run that
// drops the entry ends the offer, adding it back is a new offer to approve (the D4 ruling), and a rejected offer stays
// rejected while runs repeat its entry. A run for another issue carries nothing in force and no offer.
const nextInForce =
  (approved: ReadonlySet<string | null>) =>
  (previous: InForce, located: LocatedRecord): InForce => {
    const { issue, paths: entries } = scopeOf(located)
    const carried = issue === previous.issue ? previous : undefined
    const paths: string[] = []
    const widening: Widening[] = []
    for (const entry of entries) {
      const offer = carried?.widening.find((pending) => pending.entry === entry)
      const subject = offer?.subject ?? JSON.stringify([issue, located.location, entry])
      if (carried?.paths.includes(entry) || approved.has(driftIdOf('widening', subject))) paths.push(entry)
      else widening.push({ entry, subject })
    }
    return { issue, paths, widening }
  }

// The scope in force starts as the first run's entries, then follows each later run (nextInForce): a narrowing is free.
export const scopeRecordOf = (file: AgentFlowFile, answerRecord?: AgentFlowFile): ScopeRecordRead => {
  if (typeof file !== 'string') return { record: null, errors: unavailableErrors(scopeRunsContract.file, file) }
  const { records, errors } = readJsonl(scopeRunsContract, file)
  if (errors.length > 0 || records.length === 0) return { record: null, errors }
  const [first, ...later] = records as [LocatedRecord, ...LocatedRecord[]]
  const firstRun = first.record as ScopeRun
  const last = (records.at(-1) as LocatedRecord).record as ScopeRun
  const { paths, widening } = later.reduce(nextInForce(approvedIdsOf(answerRecord)), { ...scopeOf(first), widening: [] })
  return { record: { base: firstRun.base, target: last.target, paths, scope: last.scope, widening }, errors: [] }
}

// Each offer waiting for approval is an issue-level item: its subject is the offer's, the text the entry.
export const wideningOf = (record: ScopeRecord | null): DriftCandidate[] =>
  (record?.widening ?? []).map(({ entry, subject }) => ({ kind: 'widening', subject, location: null, step: null, text: entry }))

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

// The daemon found the recorded base no longer an ancestor of HEAD (a history rewrite): the paths git lists would
// run from a merge-base that no longer says what the agent changed, so one item says so instead of one item per file.
// Known limit: no writer run moves the recorded base (the first run's is kept), so the item keeps its id, and once
// acknowledged no out_of_scope item is listed for this worktree until a later slice re-anchors the base.
export const lostBaseOf = (record: ScopeRecord | null): DriftCandidate[] =>
  record === null
    ? []
    : [
        {
          kind: 'lost_base',
          subject: `base ${record.base}`,
          location: null,
          step: null,
          text: 'The recorded base is no longer an ancestor of HEAD: changes outside the scope are not listed',
          options: ['Acknowledge'],
        },
      ]
