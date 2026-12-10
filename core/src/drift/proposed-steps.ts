import type { PlanStep } from '../contracts/plan'

// What a detector found, before drift.ts gives it an id: the subject is what the id is a digest of.
export type DriftCandidate = {
  readonly kind: string
  readonly subject: string
  readonly location: string
  readonly step: PlanStep
}

// The lifecycle's own bound on the rework number (step-lifecycle.ts reworkPattern).
const reworkSuffix = /\.rework-([1-9][0-9]{0,8})$/

// The rework the step lifecycle creates when a done step restarts (step-lifecycle.ts reworkOf):
// id "<parent id>.rework-<n>", title "<parent title> (rework <n>)", the role of its done parent.
const isRework = (step: PlanStep, steps: readonly PlanStep[]): boolean => {
  const match = reworkSuffix.exec(step.id)
  if (match === null) return false
  const parentId = step.id.slice(0, match.index)
  return steps.some(
    (parent) =>
      parent.id === parentId &&
      parent.status === 'done' &&
      parent.role === step.role &&
      step.title === `${parent.title} (rework ${match[1]})`,
  )
}

// A step the agent proposed after the plan started (drift-detection.md section 1, row S1). The subject
// is the step id: unique in plan.json (readPlan refuses duplicates) and kept when the title changes.
// A rework and a step of the team's standard process (the host's titles, R-C) count as planned.
export const proposedStepsOf = (steps: readonly PlanStep[], standardTitles: ReadonlySet<string>): DriftCandidate[] =>
  steps.flatMap((step, index) =>
    step.origin === 'proposed' && !isRework(step, steps) && !standardTitles.has(step.title)
      ? [{ kind: 'added_step', subject: step.id, location: `steps[${index}]`, step }]
      : [],
  )
