import { MAX_TEXT_LENGTH } from '../contracts/contract-error'
import type { ContractError } from '../contracts/contract-error'
import { readPlan } from '../contracts/plan'
import type { ReadPlanResult } from '../contracts/plan'

// A leaf module: snapshot.ts and the drift input readers both use it, and snapshot.ts imports drift.

export type FileUnavailable = {
  readonly unavailable: 'missing' | 'unreadable' | 'too-large'
}

export type AgentFlowFile = string | FileUnavailable

const unavailableMessages: Record<FileUnavailable['unavailable'], string> = {
  missing: 'is missing',
  unreadable: 'cannot be read',
  'too-large': `exceeds ${MAX_TEXT_LENGTH} characters`,
}

export const unavailableError = (file: string, code: FileUnavailable['unavailable']): ContractError => ({
  file,
  location: null,
  field: null,
  message: unavailableMessages[code],
})

export const unavailableErrors = (file: string, { unavailable }: FileUnavailable): ContractError[] =>
  unavailable === 'missing' ? [] : [unavailableError(file, unavailable)]

export const readPlanFile = (planFile: AgentFlowFile): ReadPlanResult =>
  typeof planFile === 'string'
    ? readPlan(planFile)
    : { accepted: false, errors: [unavailableError('plan.json', planFile.unavailable)] }
