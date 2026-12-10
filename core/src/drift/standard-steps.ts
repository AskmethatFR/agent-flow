import type { ContractError } from '../contracts/contract-error'
import { unavailableErrors } from '../snapshot/agent-flow-file'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'

// The operator's standard-steps.json, outside every worktree (drift-items.md, R-C).
const standardStepsFile = 'standard-steps.json'

export type StandardTitles = {
  readonly titles: ReadonlySet<string>
  readonly errors: readonly ContractError[]
}

// Text that is not JSON, and JSON null, throw: no titles.
const titlesIn = (text: string): unknown => {
  try {
    return (JSON.parse(text) as { readonly titles?: unknown }).titles
  } catch {}
}

const isTitleList = (titles: unknown): titles is readonly string[] =>
  Array.isArray(titles) && titles.every((title) => typeof title === 'string')

const invalidStandardSteps: StandardTitles = {
  titles: new Set(),
  errors: [
    {
      file: standardStepsFile,
      location: null,
      field: null,
      message: 'must be a JSON object whose titles are an array of strings',
    },
  ],
}

// No titles means every proposed step is listed: a false positive, never a hidden step.
export const standardTitlesOf = (file: AgentFlowFile): StandardTitles => {
  if (typeof file !== 'string') return { titles: new Set(), errors: unavailableErrors(standardStepsFile, file) }
  const titles = titlesIn(file)
  return isTitleList(titles) ? { titles: new Set(titles), errors: [] } : invalidStandardSteps
}
