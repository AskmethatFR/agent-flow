import type { ValidationResult } from '@agent-flow/core/contracts'
import { decisionsFile } from '../shared/confinement'
import { appendDecision } from './index'

const usage = 'usage: agent-flow-decision <worktree> <decision-json>\n'

const notJson: ValidationResult = {
  accepted: false,
  errors: [{ file: decisionsFile, location: null, field: null, message: 'is not valid JSON' }],
}

const parse = (text: string): { readonly value: unknown } | ValidationResult => {
  try {
    return { value: JSON.parse(text) }
  } catch {
    return notJson
  }
}

export const runDecisionCommand = (
  args: readonly string[],
  writeError: (text: string) => void,
): number => {
  if (args.length !== 2) {
    writeError(usage)
    return 2
  }
  const [worktree, text] = args as readonly [string, string]
  const parsed = parse(text)
  const result = 'value' in parsed ? appendDecision(worktree, parsed.value) : parsed
  if (result.accepted) return 0
  writeError(`${JSON.stringify({ errors: result.errors })}\n`)
  return 1
}
