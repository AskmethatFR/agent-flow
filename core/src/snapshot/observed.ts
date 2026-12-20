import type { SnapshotStep } from './snapshot'
import { instantOf, waitingTimeFrom } from './time-spent'
import type { TimeSpent } from './time-spent'

export type ObservedTiming =
  | { readonly receivedAt: string; readonly observedAt: string }
  | { readonly receivedAt: string; readonly endedAt: string }

export type ObservedEntry = {
  readonly item?: unknown
  readonly timing?: ObservedTiming
}

export type ObservedSteps = {
  readonly steps: readonly SnapshotStep[]
  readonly currentStepId: string | null
}

const MAX_OBSERVED_STEPS = 50
const MAX_OBSERVED_TEXT_LENGTH = 200

type Launch = {
  readonly title: string
  readonly role: string
  readonly running: boolean
  readonly timing: ObservedTiming | undefined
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

const timeSpentOfLaunch = (timing: ObservedTiming | undefined): TimeSpent | null =>
  timing === undefined
    ? null
    : waitingTimeFrom(instantOf(timing.receivedAt), new Date(spanEndOf(timing)))

const toStep = (launch: Launch, index: number): SnapshotStep => ({
  id: `observed-${index + 1}`,
  title: launch.title,
  role: launch.role,
  status: launch.running ? 'in_progress' : 'done',
  origin: 'observed',
  timeSpent: timeSpentOfLaunch(launch.timing),
  decisions: [],
  omittedDecisions: 0,
  facts: [],
  omittedFacts: 0,
  ranTool: false,
})

export const observedStepsOf = (entries: readonly ObservedEntry[]): ObservedSteps => {
  const launches = entries.flatMap((entry) => {
    const launch = launchOf(entry)
    return launch === null ? [] : [launch]
  })
  const kept = launches.slice(Math.max(0, launches.length - MAX_OBSERVED_STEPS))
  const offset = launches.length - kept.length
  const steps = kept.map((launch, index) => toStep(launch, offset + index))
  const current = steps.filter((step) => step.status === 'in_progress').at(-1)
  return { steps, currentStepId: current?.id ?? null }
}
