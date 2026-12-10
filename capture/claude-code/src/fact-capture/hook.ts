export {}

// The event carries no instant, so the hook's own clock is the end of the run: it is read before
// the module is imported and before stdin is read, to stay as near to the run end as the process
// start allows. The report is fresh only if it was written in [end - duration_ms, end]. On a
// PreToolUse the same clock is the start of the run. The host state goes under the home of the user.
const startedAt = new Date()
try {
  const { captureFact, markInvoker, readBoundedInput, scopeInvokerOf, scopeRefusalOf } = await import('./index')
  const input = readBoundedInput(0)
  // #223: exit 2 blocks the call and shows stderr; it comes before any run mark, as a blocked call never ends.
  const refusal = scopeRefusalOf(input)
  if (refusal !== undefined) {
    process.stderr.write(refusal)
    process.exit(2)
  }
  const { homedir } = await import('node:os')
  // #224: an allowed writer run gets the invoker the host observed, marked in the session worktree's host state.
  const invoker = scopeInvokerOf(input)
  if (invoker !== undefined) markInvoker(homedir(), process.env.CLAUDE_PROJECT_DIR ?? '', invoker)
  captureFact(input, process.env.CLAUDE_PROJECT_DIR, () => startedAt, homedir())
} catch {}
process.exit(0)
