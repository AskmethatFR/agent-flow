import type { AgentDisplayState } from '../agent-state/agent-state'
import type { Decision } from '../contracts/decisions'
import type { PlanStep } from '../contracts/plan'
import type { CurrentAgent } from './snapshot'

// One row of the Agents card: the plan role and what the panel shows for it.
export type AgentRow = {
  readonly role: string
  readonly label: string
  // The text the row shows, written here: the panel maps no state.
  readonly state: string
  // The model of the role's latest decision declaring one; absent when none does.
  readonly model?: string
}

// A Map, not an object: a role named after an Object member ("constructor") stays as written.
const labels: ReadonlyMap<string, string> = new Map([
  ['qa', 'QA'],
  ['security', 'Security'],
  ['pm', 'PM'],
  ['architect', 'Architect'],
])

const devRole = /^dev-([a-z])$/

// A role with no known label is shown as written; the panel strips and bounds it.
const labelOf = (role: string): string => {
  const dev = devRole.exec(role)
  if (dev !== null) return `Dev ${(dev[1] as string).toUpperCase()}`
  return labels.get(role) ?? role
}

const hostStates: Record<AgentDisplayState, string> = { running: 'Running', stopped: 'Stopped', unknown: 'Unknown' }

const stateOf = (steps: readonly PlanStep[], current: CurrentAgent | null, role: string): string => {
  if (current?.role === role) return hostStates[current.state]
  const own = steps.filter((step) => step.role === role)
  // A live step the host gives no state for: not current, or no host status read.
  if (own.some(({ status }) => status === 'in_progress')) return 'Unknown'
  if (own.every(({ status }) => status === 'done')) return 'Done'
  if (own.some(({ status }) => status === 'done')) return 'Waiting'
  const first = steps.findIndex((step) => step.role === role)
  const before = steps[first - 1]
  return before === undefined ? 'Not started' : `Not started · starts after ${before.title}`
}

// The model each role declared last, in file order: a later decision declaring none keeps it.
export const modelsOf = (decisions: readonly Decision[]): ReadonlyMap<string, string> =>
  new Map(decisions.flatMap(({ role, model }) => (model === undefined ? [] : [[role, model] as const])))

// One row per role of the plan, in the order its first step appears.
export const agentsOf = (
  steps: readonly PlanStep[],
  current: CurrentAgent | null,
  models: ReadonlyMap<string, string>,
): readonly AgentRow[] =>
  [...new Set(steps.map(({ role }) => role))].map((role) => {
    const model = models.get(role)
    return {
      role,
      label: labelOf(role),
      state: stateOf(steps, current, role),
      ...(model === undefined ? {} : { model }),
    }
  })
