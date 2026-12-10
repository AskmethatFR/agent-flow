import { writeScope } from './index'

const usage = 'usage: agent-flow-scope <worktree>\n'

// No issue argument: the issue number comes from the worktree's binding in host state only.
// home is the folder under which the host keeps its state (os.homedir() in the launcher).
export const runScopeCommand = (
  args: readonly string[],
  home: string,
  writeOut: (text: string) => void,
  writeError: (text: string) => void,
): number => {
  if (args.length !== 1) {
    writeError(usage)
    return 2
  }
  const result = writeScope(home, args[0] as string)
  if (result.accepted) {
    writeOut('written\n')
    return 0
  }
  writeError(`${JSON.stringify({ errors: result.errors })}\n`)
  return 1
}
