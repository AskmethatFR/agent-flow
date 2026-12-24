import type { TimeSpent } from './time-spent'
import { placementOf, visibleStepsOf, waitingSentenceOf } from './verdict'
import type { VerdictStep } from './verdict'

export type SummarySegment = 'todo' | 'in_progress' | 'done' | 'contradicted'

type SummaryFact = { readonly origin: 'verified' | 'declared' | 'observed' | 'contradicted' }

export type SummaryStep = VerdictStep & { readonly facts: readonly SummaryFact[] }

export type SummaryInput = {
  readonly steps: readonly SummaryStep[]
  readonly currentStepId: string | null
  readonly queue: readonly { readonly waitingTime: TimeSpent | null }[]
  readonly omittedRequests: number
  readonly requestsUnreadable: boolean
  readonly scenarios?: { readonly green: number; readonly total: number }
}

export type SnapshotSummary = {
  readonly segments: readonly SummarySegment[]
  readonly stepPosition?: string
  readonly stepTitle?: string
  readonly stepTime?: string
  readonly scenarios?: string
  readonly contradictedClaims?: string
  readonly proposedSteps?: string
  readonly waiting?: string
}

const contradictedCountOf = (steps: readonly SummaryStep[]): number =>
  steps.reduce((total, step) => total + step.facts.filter(({ origin }) => origin === 'contradicted').length, 0)

const proposedCountOf = (steps: readonly SummaryStep[]): number =>
  steps.filter((step) => step.origin === 'proposed' && step.status === 'todo').length

const segmentOf = (step: SummaryStep): SummarySegment =>
  step.facts.some(({ origin }) => origin === 'contradicted') ? 'contradicted' : step.status

const countLineOf = (count: number, singular: string, plural: string): string | undefined => {
  if (count === 0) return undefined
  return `${count} ${count === 1 ? singular : plural}`
}

const scenariosLineOf = (scenarios: SummaryInput['scenarios']): string | undefined =>
  scenarios === undefined ? undefined : `${scenarios.green} of ${scenarios.total} scenarios green (verified)`

export const summaryOf = (input: SummaryInput): SnapshotSummary => {
  const visible = visibleStepsOf(input.steps)
  const placement = placementOf(visible, input.currentStepId)
  const scenarios = scenariosLineOf(input.scenarios)
  const contradicted = countLineOf(contradictedCountOf(input.steps), 'claim contradicted', 'claims contradicted')
  const proposed = countLineOf(proposedCountOf(input.steps), 'proposed step', 'proposed steps')
  const waiting = waitingSentenceOf(input)
  return {
    segments: visible.map(segmentOf),
    ...(placement === null ? {} : { stepPosition: placement.position, stepTitle: placement.title }),
    ...(placement?.timeSpent == null ? {} : { stepTime: placement.timeSpent }),
    ...(scenarios === undefined ? {} : { scenarios }),
    ...(contradicted === undefined ? {} : { contradictedClaims: contradicted }),
    ...(proposed === undefined ? {} : { proposedSteps: proposed }),
    ...(waiting === '' ? {} : { waiting }),
  }
}
