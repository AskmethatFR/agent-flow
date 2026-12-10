import { capErrors } from '../contracts/contract-error'
import type { ContractError } from '../contracts/contract-error'
import type { PlanStep } from '../contracts/plan'
import type { QueuedRequest } from '../snapshot/queued-request'
import { digestOf } from './digest'
import { proposedStepsOf } from './proposed-steps'

// The most UTF-8 bytes of a subject handed to digestOf (the #215 security review): a subject past it
// gets no item and one error, never a truncated subject, which would let two subjects share an id.
export const MAX_SUBJECT_BYTES = 1024

// Reserved for computed items: the requests reader refuses an agent request whose id starts with it (Q4).
export const DRIFT_ID_PREFIX = 'drift:'

export type Drift = { readonly items: readonly QueuedRequest[]; readonly errors: readonly ContractError[] }

const planFile = 'plan.json'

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

// Drift items are computed on every snapshot build and never written (drift-detection.md section 1, Q4).
export const driftOf = (steps: readonly PlanStep[], standardTitles: ReadonlySet<string> = new Set()): Drift => {
  const items: QueuedRequest[] = []
  const refused: ContractError[] = []
  for (const { kind, subject, location, step } of proposedStepsOf(steps, standardTitles)) {
    const refusal = refusalOf(subject)
    if (refusal !== null) {
      refused.push({ file: planFile, location, field: 'id', message: refusal })
      continue
    }
    items.push({
      id: `${DRIFT_ID_PREFIX}${kind}:${digestOf(subject)}`,
      step: step.id,
      role: step.role,
      type: kind,
      text: step.title,
      options: ['Approve', 'Reject'],
      blocking: false,
      waitingTime: null,
      origin: 'detected',
    })
  }
  return { items, errors: capErrors(planFile, refused) }
}
