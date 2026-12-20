import type { SnapshotStep } from './snapshot'

export type ObservedEntry = {
  readonly item?: unknown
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
}

const recordOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null

const textOf = (value: unknown): string =>
  typeof value === 'string' ? Array.from(value).slice(0, MAX_OBSERVED_TEXT_LENGTH).join('') : ''

const launchOf = (item: unknown): Launch | null => {
  const fields = recordOf(item)
  if (fields === null || fields.type !== 'tool_call') return null
  const detail = recordOf(fields.detail)
  if (detail === null || detail.type !== 'sub_agent') return null
  return {
    title: textOf(detail.description),
    role: textOf(detail.subAgentType),
    running: fields.status === 'running',
  }
}

const toStep = (launch: Launch, index: number): SnapshotStep => ({
  id: `observed-${index + 1}`,
  title: launch.title,
  role: launch.role,
  status: launch.running ? 'in_progress' : 'done',
  origin: 'observed',
  timeSpent: null,
  decisions: [],
  omittedDecisions: 0,
  facts: [],
  omittedFacts: 0,
  ranTool: false,
})

export const observedStepsOf = (entries: readonly ObservedEntry[]): ObservedSteps => {
  const launches = entries.flatMap((entry) => {
    const launch = launchOf(recordOf(entry)?.item)
    return launch === null ? [] : [launch]
  })
  const kept = launches.slice(Math.max(0, launches.length - MAX_OBSERVED_STEPS))
  const offset = launches.length - kept.length
  const steps = kept.map((launch, index) => toStep(launch, offset + index))
  const current = steps.filter((step) => step.status === 'in_progress').at(-1)
  return { steps, currentStepId: current?.id ?? null }
}
