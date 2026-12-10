import { bindIssue, isExistingPlanRefusal, seedPlan } from './index'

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
  const seeded = seedPlan(worktree, issue, title)
  const result = seeded.accepted ? bindIssue(home, worktree, issue) : seeded
  if (result.accepted) return 0
  writeError(`${JSON.stringify({ errors: result.errors })}\n`)
  return isExistingPlanRefusal(result) ? 3 : 1
}
