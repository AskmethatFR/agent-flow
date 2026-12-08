import { join } from 'node:path'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { decisionStepOf } from '@agent-flow/core/lifecycle'
import { readPlan } from './confinement'
import type { ReadIo, Refuse } from './confinement'

export type Completed = { readonly record: unknown }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// A record with no step is filed under its role's step in progress; a step other than that one is refused.
// `file` names the contract file the refusals are about. Shared by the decision and request writers.
// `ownStepOnly` refuses a role that has no step of its own, instead of filing it under the only step in progress.
export const withStepInProgress = (
  io: ReadIo,
  directory: string,
  record: unknown,
  file: string,
  refuse: Refuse,
  ownStepOnly = false,
): Completed | ValidationResult => {
  if (!isRecord(record)) return { record }
  const plan = readPlan(io, join(directory, 'plan.json'))
  if ('accepted' in plan) return plan
  const resolved = decisionStepOf(plan.text, record.role, file)
  if (!resolved.accepted) return resolved
  if (ownStepOnly && resolved.attachment === 'only-step') return refuse('has no step in progress', 'role')
  if (!Object.hasOwn(record, 'step')) return { record: { ...record, step: resolved.stepId } }
  if (record.step !== resolved.stepId) return refuse('is not the step in progress', 'step')
  return { record }
}
