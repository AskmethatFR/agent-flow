import type { ContractError } from '../contracts/contract-error'
import { readPlan } from '../contracts/plan'
import type { PlanStep } from '../contracts/plan'
import { instantTime } from './instant'

export type DecisionStepResult =
  | {
      readonly accepted: true
      readonly stepId: string
      readonly attachment: 'role' | 'only-step'
    }
  | { readonly accepted: false; readonly errors: readonly [ContractError, ...ContractError[]] }

export type FactStepResult =
  | {
      readonly accepted: true
      readonly stepId: string
      readonly attachment: 'role' | 'only-step'
    }
  | { readonly accepted: true; readonly stepId: null; readonly attachment: 'unattached' }
  | { readonly accepted: false; readonly errors: readonly [ContractError, ...ContractError[]] }

const refused = (file: string, field: string, message: string): DecisionStepResult => ({
  accepted: false,
  errors: [{ file, location: null, field, message }],
})

const startOf = (step: PlanStep): number => {
  const start = instantTime(step.startedAt)
  return Number.isNaN(start) ? Number.NEGATIVE_INFINITY : start
}

const latestStarted = (steps: readonly PlanStep[]): PlanStep | undefined => {
  let latest: PlanStep | undefined
  let latestStart = Number.NEGATIVE_INFINITY
  for (const step of steps) {
    const start = startOf(step)
    if (latest === undefined || start > latestStart) {
      latest = step
      latestStart = start
    }
  }
  return latest
}

type StepChoice =
  | { readonly kind: 'role' | 'only-step'; readonly stepId: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'ambiguous' }

const stepChoiceOf = (steps: readonly PlanStep[], role: unknown): StepChoice => {
  const inProgress = steps.filter((step) => step.status === 'in_progress')
  const own = latestStarted(inProgress.filter((step) => step.role === role))
  if (own !== undefined) return { kind: 'role', stepId: own.id }
  const [only, ...others] = inProgress
  if (only === undefined) return { kind: 'none' }
  if (others.length > 0) return { kind: 'ambiguous' }
  return { kind: 'only-step', stepId: only.id }
}

// `file` names the contract file the refusal is about: the decisions by default, requests for the request writer.
export function decisionStepOf(
  plan: string,
  role: unknown,
  file = 'decisions.jsonl',
): DecisionStepResult {
  const read = readPlan(plan)
  if (!read.accepted) return read
  const choice = stepChoiceOf(read.plan.steps, role)
  if (choice.kind === 'none') return refused(file, 'step', 'no step is in progress')
  if (choice.kind === 'ambiguous') return refused(file, 'role', 'has no step in progress')
  return { accepted: true, stepId: choice.stepId, attachment: choice.kind }
}

export function factStepOf(plan: string, role: unknown): FactStepResult {
  const read = readPlan(plan)
  if (!read.accepted) return read
  const choice = stepChoiceOf(read.plan.steps, role)
  if (choice.kind === 'none' || choice.kind === 'ambiguous') {
    return { accepted: true, stepId: null, attachment: 'unattached' }
  }
  return { accepted: true, stepId: choice.stepId, attachment: choice.kind }
}
