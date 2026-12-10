import { MAX_FAILURES, MAX_TEST_ID_LENGTH } from '../contracts/verified-facts'
import type { FailedTest } from '../snapshot/test-report'

export type Failure = { readonly test: string; readonly fingerprint: string }

// verified-fact:2 (slice S21): each failed test becomes its id `<file> > <name>` and the fingerprint
// of its message, never the message. The capture supplies both functions, core holds no path or
// hash: fingerprintOf is its hash (core has no SHA-256 yet, design S0), relativeFileOf turns the
// suite file into a path relative to the worktree, or undefined for a file outside it (Security F1:
// no machine path is stored). An id past MAX_TEST_ID_LENGTH is dropped, not cut: a cut could merge
// two tests into one key and raise a false loop, a drop only misses one. Past MAX_FAILURES, the
// first ones of the report stay.
export const failuresOf = (
  failedTests: readonly FailedTest[],
  fingerprintOf: (message: string) => string,
  relativeFileOf: (file: string) => string | undefined,
): { readonly failures?: readonly Failure[] } => {
  const kept = failedTests
    .flatMap(({ file, name, message }) => {
      const relative = relativeFileOf(file)
      return relative === undefined ? [] : [{ test: `${relative} > ${name}`, message }]
    })
    .filter(({ test }) => test.length <= MAX_TEST_ID_LENGTH)
    .slice(0, MAX_FAILURES)
  // A run with no failure keeps the verified-fact:1 shape: no failures field.
  return kept.length === 0
    ? {}
    : { failures: kept.map(({ test, message }) => ({ test, fingerprint: fingerprintOf(message) })) }
}
