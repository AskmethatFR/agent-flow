import type { PlanStep } from '../contracts/plan'
import { reworkNumberOf } from '../lifecycle/step-lifecycle'

// What a detector found, before drift.ts gives it an id: the subject is what the id is a digest of. An issue-level
// candidate has no step (Q8) and no location.
export type DriftCandidate = {
  readonly kind: string
  readonly subject: string
  readonly location: string | null
  readonly step: PlanStep | null
  readonly text: string
}

// The rework the step lifecycle creates when a done step restarts: its id and title as reworkNumberOf
// reads them, and the role of its done parent. The parent id is what precedes the last ".rework-"; an id
// without one names no parent reworkNumberOf accepts.
const isRework = (step: PlanStep, byId: ReadonlyMap<string, PlanStep>): boolean => {
  const parent = byId.get(step.id.slice(0, step.id.lastIndexOf('.rework-')))
  return (
    parent !== undefined && parent.status === 'done' && parent.role === step.role && reworkNumberOf(parent, step) > 0
  )
}

// A step the agent proposed after the plan started (drift-detection.md section 1, row S1). The subject
// is the step id: unique in plan.json (readPlan refuses duplicates) and kept when the title changes.
// A rework and a step of the team's standard process (the host's titles, R-C) count as planned.
export const proposedStepsOf = (steps: readonly PlanStep[], standardTitles: ReadonlySet<string>): DriftCandidate[] => {
  const byId = new Map(steps.map((step) => [step.id, step]))
  return steps.flatMap((step, index) =>
    step.origin === 'proposed' && !isRework(step, byId) && !standardTitles.has(step.title)
      ? [{ kind: 'added_step', subject: step.id, location: `steps[${index}]`, step, text: step.title }]
      : [],
  )
}
