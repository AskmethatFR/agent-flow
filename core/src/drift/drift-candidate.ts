import type { PlanStep } from '../contracts/plan'

// What a detector found, before drift.ts gives it an id: the subject is what the id is a digest of. An issue-level
// candidate has no step (Q8) and no location. A leaf module: every detector and drift.ts use it.
export type DriftCandidate = {
  readonly kind: string
  readonly subject: string
  readonly location: string | null
  readonly step: PlanStep | null
  readonly text: string
  // An item that changes nothing offers one option; absent, the item offers Approve and Reject.
  readonly options?: readonly string[]
}
