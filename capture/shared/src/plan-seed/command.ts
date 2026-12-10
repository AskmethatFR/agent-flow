import type { ValidationResult } from '@agent-flow/core/contracts'
import { createPlan } from '@agent-flow/core/lifecycle'
import { bindIssue, checkBinding, isTakenSlotRefusal, seedPlan } from './index'

const usage = 'usage: agent-flow-plan <worktree> <issue> <title>\n'

// home is the folder under which the host keeps its state (os.homedir() in the launcher).
export const runPlanCommand = (
  args: readonly string[],
  writeError: (text: string) => void,
  home: string,
): number => {
  if (args.length !== 3) {
    writeError(usage)
    return 2
  }
  const [worktree, issue, title] = args as readonly [string, string, string]
  // The issue and title are validated first, so a bad argument exits 1 whatever the binding. The binding is read
  // before the seed and written after it: a refused binding seeds no plan.
  let result: ValidationResult = createPlan(issue, title)
  if (result.accepted) result = checkBinding(home, worktree, issue)
  if (result.accepted) result = seedPlan(worktree, issue, title)
  if (result.accepted) result = bindIssue(home, worktree, issue)
  if (result.accepted) return 0
  writeError(`${JSON.stringify({ errors: result.errors })}\n`)
  return isTakenSlotRefusal(result) ? 3 : 1
}
