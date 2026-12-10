import { MAX_FAILURES, isBoundedTestId } from '../contracts/verified-facts'
import type { FailedTest } from '../snapshot/test-report'

export type Failure = { readonly test: string; readonly fingerprint: string }

// By UTF-16 code units, never by locale, so every host keeps the same failures.
export const byTestId = (a: { readonly test: string }, b: { readonly test: string }): number =>
  a.test < b.test ? -1 : Number(a.test > b.test)

// verified-fact:2 (slice S21): each failed test becomes its id `<file> > <name>` and the fingerprint
// of its message, never the message. The capture supplies both functions: fingerprintOf is core's
// digestOf (sha256/128); relativeFileOf turns the suite file into a path relative to the worktree,
// or undefined for a file outside it, so no machine path is stored. An id past the bound, counted
// as the line writes it, is dropped, not cut: a cut could merge two tests into one key and raise a
// false loop, a drop only misses one. Past MAX_FAILURES, the smallest ids stay.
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
    .filter(({ test }) => isBoundedTestId(test))
    // Dev-lead F2: by id, so a red run keeps the same failures whatever order vitest reports them in.
    .sort(byTestId)
    .slice(0, MAX_FAILURES)
  // A run with no failure keeps the verified-fact:1 shape: no failures field.
  return kept.length === 0
    ? {}
    : { failures: kept.map(({ test, message }) => ({ test, fingerprint: fingerprintOf(message) })) }
}
