import type { TimeSpent } from './time-spent'

export type VerdictInput = {
  readonly steps: readonly {
    readonly id: string
    readonly title: string
    readonly status: 'todo' | 'in_progress' | 'done'
    readonly origin: 'planned' | 'proposed' | 'observed'
    readonly timeSpent: TimeSpent | null
  }[]
  readonly currentStepId: string | null
  readonly queue: readonly { readonly waitingTime: TimeSpent | null; readonly origin?: 'request' | 'detected' }[]
  readonly omittedRequests: number
  readonly requestsUnreadable: boolean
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

const stepSentenceOf = (input: VerdictInput): string => {
  const steps = input.steps.filter((step) => step.origin !== 'proposed' || step.status !== 'todo')
  const index = steps.findIndex(({ id }) => id === input.currentStepId)
  const step = steps[index]
  if (step === undefined) return ''
  const position = `Step ${index + 1} of ${steps.length}, ${titleOf(step.title)}`
  return step.timeSpent === null ? `${position}.` : `${position} for ${minutesOf(step.timeSpent)}.`
}

const waitingSentenceOf = (input: VerdictInput): string => {
  if (input.requestsUnreadable) return ''
  const count = input.queue.length + input.omittedRequests
  if (count === 0) return 'Nothing is waiting for you.'
  const oldest = input.queue[0]?.waitingTime
  const wait = oldest === null || oldest === undefined ? '' : `, the oldest for ${minutesOf(oldest)}`
  const subject = count === 1 ? 'decision is' : 'decisions are'
  return `${count} ${subject} waiting for you${wait}.`
}

export const verdictOf = (input: VerdictInput): string =>
  [stepSentenceOf(input), waitingSentenceOf(input)].filter((part) => part !== '').join(' ')
