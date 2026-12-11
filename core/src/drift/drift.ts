import { capErrors } from '../contracts/contract-error'
import type { ContractError } from '../contracts/contract-error'
import { readJsonl } from '../contracts/jsonl'
import type { PlanStep } from '../contracts/plan'
import { responseIdsOf, responsesContract } from '../contracts/responses'
import { readPlanFile, unavailableErrors } from '../snapshot/agent-flow-file'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import type { QueuedRequest } from '../snapshot/queued-request'
import { digestOf } from './digest'
import { proposedStepsOf } from './proposed-steps'
import type { DriftCandidate } from './drift-candidate'
import { GIT_CHANGES_FILE } from './out-of-scope'
import { standardTitlesOf } from './standard-steps'

// The most UTF-8 bytes of a subject handed to digestOf (the #215 security review): a subject past it
// gets no item and one error, never a truncated subject, which would let two subjects share an id.
export const MAX_SUBJECT_BYTES = 1024

// Reserved for computed items: the requests reader refuses an agent request whose id starts with it (Q4).
export const DRIFT_ID_PREFIX = 'drift:'

export type Drift = { readonly items: readonly QueuedRequest[]; readonly errors: readonly ContractError[] }

const planFile = 'plan.json'
const recordFile = 'answer-record'

const utf8 = new TextEncoder()

// A lone surrogate under the u flag: String.prototype.isWellFormed is ES2024, the tsconfig lib is ES2022.
const loneSurrogate = /\p{Cs}/u

// TextEncoder turns a lone surrogate into U+FFFD, so two such subjects could share one id.
const refusalOf = (subject: string): string | null => {
  if (loneSurrogate.test(subject)) return 'is not well-formed Unicode, so its drift item cannot be listed'
  if (utf8.encode(subject).length > MAX_SUBJECT_BYTES) {
    return `exceeds ${MAX_SUBJECT_BYTES} bytes, so its drift item cannot be listed`
  }
  return null
}

// The id of a drift item, built once for driftOf and for the readers of an answer (scope-record.ts); a subject
// refusalOf turns down gets none, so no answer can name it.
export const driftIdOf = (kind: string, subject: string): string | null =>
  refusalOf(subject) === null ? `${DRIFT_ID_PREFIX}${kind}:${digestOf(subject)}` : null

type Listed = { readonly items: readonly QueuedRequest[]; readonly errors: readonly ContractError[] }

// The candidates of one source, its refusals capped under its file: an issue-level candidate has no step (Q8), so
// no step id and no role.
const listedOf = (candidates: readonly DriftCandidate[], file: string, answered: ReadonlySet<string> | null): Listed => {
  const items: QueuedRequest[] = []
  const refused: ContractError[] = []
  // Two subjects can share an id (two git paths decoded to the same U+FFFD text); the panel keys rows by id.
  const listed = new Set<string>()
  for (const { kind, subject, location, step, text, options } of candidates) {
    const refusal = refusalOf(subject)
    if (refusal !== null) {
      refused.push({ file, location, field: 'id', message: refusal })
      continue
    }
    const id = driftIdOf(kind, subject) as string
    if (answered?.has(id) || listed.has(id)) continue
    listed.add(id)
    items.push({
      id,
      step: step?.id ?? null,
      role: step?.role ?? '',
      type: kind,
      text,
      options: options ?? ['Approve', 'Reject'],
      blocking: false,
      waitingTime: null,
      origin: 'detected',
    })
  }
  return { items, errors: capErrors(file, refused) }
}

// Drift items are computed on every snapshot build and never written (drift-detection.md section 1, Q4). The
// issue-level candidates (out-of-scope.ts) come from the paths git lists.
export const driftOf = (
  steps: readonly PlanStep[],
  standardTitles: ReadonlySet<string> = new Set(),
  answerRecord: AgentFlowFile = { unavailable: 'missing' },
  issueLevel: readonly DriftCandidate[] = [],
): Drift => {
  // The ids the daemon's answer record holds: only an answer sent from the panel clears an item, never a line of
  // responses.jsonl (drift-approval.md). A record that is not text answers nothing.
  const answered =
    typeof answerRecord === 'string' ? responseIdsOf(readJsonl(responsesContract, answerRecord).records) : null
  const proposed = listedOf(proposedStepsOf(steps, standardTitles), planFile, answered)
  const changed = listedOf(issueLevel, GIT_CHANGES_FILE, answered)
  const recordErrors = typeof answerRecord === 'string' ? [] : unavailableErrors(recordFile, answerRecord)
  return { items: [...proposed.items, ...changed.items], errors: [...proposed.errors, ...changed.errors, ...recordErrors] }
}

// The shape of the id drift.ts builds for an issue-level out_of_scope item: a sha256/128 digest, lowercase hex.
const outOfScopeId = /^drift:out_of_scope:[0-9a-f]{32}$/

// An answer may name only an item the worktree lists now (the #219 security review): the plan-step items, read as the
// snapshot reads them, and the issue-level items the caller hands over (the tamper item of scope.json, S14). An
// out_of_scope id (S13, #228) is well-formed by shape alone — driftOf computed it from a path git listed, so listing
// stays the snapshot's job and the answer never re-reads it for one. A plan that cannot be read lists none.
export const isListedDriftId = (
  plan: AgentFlowFile,
  standardSteps: AgentFlowFile,
  id: string,
  issueLevel: readonly DriftCandidate[],
): boolean => {
  if (outOfScopeId.test(id)) return true
  const read = readPlanFile(plan)
  return (
    read.accepted &&
    driftOf(read.plan.steps, standardTitlesOf(standardSteps).titles, undefined, issueLevel).items.some((item) => item.id === id)
  )
}
