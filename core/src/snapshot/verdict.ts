import type { TimeSpent } from './time-spent'

export type VerdictStep = {
  readonly id: string
  readonly title: string
  readonly status: 'todo' | 'in_progress' | 'done'
  readonly origin: 'planned' | 'proposed' | 'observed'
  readonly timeSpent: TimeSpent | null
}

export type VerdictInput = {
  readonly steps: readonly VerdictStep[]
  readonly currentStepId: string | null
  readonly queue: readonly { readonly waitingTime: TimeSpent | null; readonly origin?: 'request' | 'detected' }[]
  readonly omittedRequests: number
  readonly requestsUnreadable: boolean
  readonly scenarios?: { readonly green: number; readonly total: number }
}

export type WaitingInput = Pick<VerdictInput, 'queue' | 'omittedRequests' | 'requestsUnreadable'>

export type StepPlacement = {
  readonly position: string
  readonly title: string
  readonly timeSpent: string | null
}

const MAX_TITLE_LENGTH = 200

const titleOf = (title: string): string => {
  if (title.trim() === '') return 'Untitled step'
  const codePoints = Array.from(title)
  return codePoints.length > MAX_TITLE_LENGTH
    ? `${codePoints.slice(0, MAX_TITLE_LENGTH - 1).join('')}\u2026`
    : title
}

const minutesOf = (time: TimeSpent): string => {
  const minutes = Math.floor(time.milliseconds / 60_000)
  return minutes < 1 ? 'less than 1 min' : `${minutes} min`
}

export const visibleStepsOf = <T extends VerdictStep>(steps: readonly T[]): readonly T[] =>
  steps.filter((step) => step.origin !== 'proposed' || step.status !== 'todo')

export const placementOf = (steps: readonly VerdictStep[], currentStepId: string | null): StepPlacement | null => {
  const index = steps.findIndex(({ id }) => id === currentStepId)
  const step = steps[index]
  if (step === undefined) return null
  return {
    position: `Step ${index + 1} of ${steps.length}`,
    title: titleOf(step.title),
    timeSpent: step.timeSpent === null ? null : minutesOf(step.timeSpent),
  }
}

const stepClauseOf = (input: VerdictInput): string => {
  const placement = placementOf(visibleStepsOf(input.steps), input.currentStepId)
  if (placement === null) return ''
  const position = `${placement.position}, ${placement.title}`
  return placement.timeSpent === null ? position : `${position} for ${placement.timeSpent}`
}

export const scenariosLineOf = (scenarios: VerdictInput['scenarios']): string | undefined =>
  scenarios === undefined ? undefined : `${scenarios.green} of ${scenarios.total} scenarios green (verified)`

const waitingClauseOf = (input: WaitingInput): string => {
  if (input.requestsUnreadable) return ''
  const count = input.queue.length + input.omittedRequests
  if (count === 0) return 'nothing is waiting for you'
  const oldest = input.queue[0]?.waitingTime
  const wait = oldest === null || oldest === undefined ? '' : `, the oldest for ${minutesOf(oldest)}`
  const subject = count === 1 ? 'decision is' : 'decisions are'
  return `${count} ${subject} waiting for you${wait}`
}

// Clauses join with semicolons: the step and waiting clauses hold commas of their own.
const sentenceOf = (clauses: readonly string[]): string => {
  const text = clauses.filter((clause) => clause !== '').join('; ')
  return text === '' ? '' : `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

export const waitingSentenceOf = (input: WaitingInput): string => sentenceOf([waitingClauseOf(input)])

export const verdictOf = (input: VerdictInput): string =>
  sentenceOf([stepClauseOf(input), scenariosLineOf(input.scenarios) ?? '', waitingClauseOf(input)])
