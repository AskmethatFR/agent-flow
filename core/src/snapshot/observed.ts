import type { SnapshotFact, SnapshotStep } from './snapshot'
import { instantOf, waitingTimeFrom } from './time-spent'
import type { TimeSpent } from './time-spent'

export type ObservedTiming =
  | { readonly receivedAt: string; readonly observedAt: string }
  | { readonly receivedAt: string; readonly endedAt: string }

export type ObservedPermission = {
  readonly name: string
  readonly outcome: 'allow' | 'deny'
}

export type ObservedEntry = {
  readonly item?: unknown
  readonly timing?: ObservedTiming
  readonly permission?: ObservedPermission
}

export type ObservedSteps = {
  readonly steps: readonly SnapshotStep[]
  readonly currentStepId: string | null
  readonly unattachedFacts: readonly SnapshotFact[]
}

const MAX_OBSERVED_STEPS = 50
const MAX_OBSERVED_TEXT_LENGTH = 200
const QUESTION_SOURCE = 'AskUserQuestion'
const PERMISSION_SOURCE = 'agent.permission_resolved'

type Launch = {
  readonly title: string
  readonly role: string
  readonly running: boolean
  readonly timing: ObservedTiming | undefined
}

type Choice = {
  readonly at: number
  readonly fact: SnapshotFact
}

type Span = {
  readonly start: number
  readonly end: number
}

const recordOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null

const textOf = (value: unknown): string =>
  typeof value === 'string' ? Array.from(value).slice(0, MAX_OBSERVED_TEXT_LENGTH).join('') : ''

const launchOf = (entry: ObservedEntry): Launch | null => {
  const fields = recordOf(entry.item)
  if (fields === null || fields.type !== 'tool_call') return null
  const detail = recordOf(fields.detail)
  if (detail === null || detail.type !== 'sub_agent') return null
  return {
    title: textOf(detail.description),
    role: textOf(detail.subAgentType),
    running: fields.status === 'running',
    timing: entry.timing,
  }
}

const spanEndOf = (timing: ObservedTiming): string =>
  'endedAt' in timing ? timing.endedAt : timing.observedAt

const spanOf = (timing: ObservedTiming | undefined): Span | null => {
  if (timing === undefined) return null
  const start = instantOf(timing.receivedAt)
  const end = instantOf(spanEndOf(timing))
  return start === null || end === null || end < start ? null : { start, end }
}

const timeSpentOfLaunch = (timing: ObservedTiming | undefined): TimeSpent | null =>
  timing === undefined
    ? null
    : waitingTimeFrom(instantOf(timing.receivedAt), new Date(spanEndOf(timing)))

const utcTimeLabelOf = (at: number): string => {
  const instant = new Date(at)
  const hours = String(instant.getUTCHours()).padStart(2, '0')
  const minutes = String(instant.getUTCMinutes()).padStart(2, '0')
  return `${hours}:${minutes} UTC`
}

const isAnsweredQuestion = (fields: Record<string, unknown> | null): fields is Record<string, unknown> =>
  fields !== null &&
  fields.type === 'tool_call' &&
  fields.name === QUESTION_SOURCE &&
  fields.status === 'completed'

const answerOf = (
  detail: Record<string, unknown>,
): { readonly question: string; readonly answer: string } | null => {
  if (detail.type !== 'plain_text' || typeof detail.text !== 'string') return null
  const separator = detail.text.indexOf('\n')
  if (separator < 0) return null
  return { question: detail.text.slice(0, separator), answer: detail.text.slice(separator + 1) }
}

const choiceOf = (entry: ObservedEntry): Choice | null => {
  const fields = recordOf(entry.item)
  if (!isAnsweredQuestion(fields)) return null
  const detail = recordOf(fields.detail)
  const answer = detail === null ? null : answerOf(detail)
  const at = entry.timing === undefined ? null : instantOf(spanEndOf(entry.timing))
  if (answer === null || at === null) return null
  return {
    at,
    fact: {
      origin: 'observed',
      source: QUESTION_SOURCE,
      label: `Question: ${textOf(answer.question)} - Answer: ${textOf(answer.answer)} - ${utcTimeLabelOf(at)}`,
    },
  }
}

const outcomeLabelOf = (outcome: 'allow' | 'deny'): string => (outcome === 'allow' ? 'allowed' : 'denied')

const permissionChoiceOf = (entry: ObservedEntry): Choice | null => {
  const permission = entry.permission
  if (permission === undefined) return null
  const at = entry.timing === undefined ? null : instantOf(spanEndOf(entry.timing))
  if (at === null) return null
  return {
    at,
    fact: {
      origin: 'observed',
      source: PERMISSION_SOURCE,
      label: `Permission ${textOf(permission.name)}: ${outcomeLabelOf(permission.outcome)} - ${utcTimeLabelOf(at)}`,
    },
  }
}

const spanIndexAt = (spans: readonly (Span | null)[], at: number): number | null => {
  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const span = spans[index]
    if (span !== null && span !== undefined && span.start <= at && at <= span.end) return index
  }
  return null
}

const toStep = (launch: Launch, index: number, facts: readonly SnapshotFact[]): SnapshotStep => ({
  id: `observed-${index + 1}`,
  title: launch.title,
  role: launch.role,
  status: launch.running ? 'in_progress' : 'done',
  origin: 'observed',
  timeSpent: timeSpentOfLaunch(launch.timing),
  decisions: [],
  omittedDecisions: 0,
  facts,
  omittedFacts: 0,
  ranTool: false,
})

export const observedStepsOf = (entries: readonly ObservedEntry[]): ObservedSteps => {
  const launches = entries.flatMap((entry) => {
    const launch = launchOf(entry)
    return launch === null ? [] : [launch]
  })
  const choices = entries.flatMap((entry) => {
    const choice = choiceOf(entry)
    if (choice !== null) return [choice]
    const permission = permissionChoiceOf(entry)
    return permission === null ? [] : [permission]
  })
  const kept = launches.slice(Math.max(0, launches.length - MAX_OBSERVED_STEPS))
  const offset = launches.length - kept.length
  const spans = kept.map((launch) => spanOf(launch.timing))
  const buckets = kept.map(() => ({ facts: [] as SnapshotFact[] }))
  const unattachedFacts: SnapshotFact[] = []
  for (const choice of choices) {
    const index = spanIndexAt(spans, choice.at)
    const bucket = index === null ? undefined : buckets[index]
    if (bucket === undefined) unattachedFacts.push(choice.fact)
    else bucket.facts.push(choice.fact)
  }
  const steps = kept.map((launch, index) => toStep(launch, offset + index, buckets[index]?.facts ?? []))
  const current = steps.filter((step) => step.status === 'in_progress').at(-1)
  return { steps, currentStepId: current?.id ?? null, unattachedFacts }
}
