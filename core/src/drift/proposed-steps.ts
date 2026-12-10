import type { PlanStep } from '../contracts/plan'

// What a detector found, before drift.ts gives it an id: the subject is what the id is a digest of.
export type DriftCandidate = {
  readonly kind: string
  readonly subject: string
  readonly location: string
  readonly step: PlanStep
}

// A step the agent proposed after the plan started (drift-detection.md section 1, row S1). The subject
// is the step id: unique in plan.json (readPlan refuses duplicates) and kept when the title changes.
export const proposedStepsOf = (steps: readonly PlanStep[]): DriftCandidate[] =>
  steps.flatMap((step, index) =>
    step.origin === 'proposed' ? [{ kind: 'added_step', subject: step.id, location: `steps[${index}]`, step }] : [],
  )
