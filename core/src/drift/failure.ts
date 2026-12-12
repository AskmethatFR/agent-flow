import { MAX_FAILURES, isBoundedTestId } from '../contracts/verified-facts'
import type { FailedTest } from '../snapshot/test-report'

export type Failure = { readonly test: string; readonly fingerprint: string }

// By UTF-16 code units, never by locale, so every host keeps the same failures.
export const byTestId = (a: { readonly test: string }, b: { readonly test: string }): number =>
  a.test < b.test ? -1 : Number(a.test > b.test)

// Slice S24: noise that changes from run to run must not change the fingerprint. Security: the colour
// codes are stripped first (one linear scan), then the text is cut to MAX_MESSAGE_LENGTH, then the
// other patterns run; none has a nested or overlapping quantifier, so the cost grows with the
// bound, never with the content. Only a file-like path (its last segment has an
// extension, then optional :line:col) is noise: a route or an extensionless path like `/api/users` stays.
export const MAX_MESSAGE_LENGTH = 4096

const NOISE: readonly (readonly [RegExp, string])[] = [
  [/(?<![\w/])\/(?:[\w.-]+\/){0,32}[\w-]+(?:\.[\w-]+)+(?::\d+){0,2}/g, '<path>'],
  [/\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?/g, '<time>'],
  [/\b\d{1,10}(?:\.\d{1,10})? ?m?s\b/g, '<duration>'],
]

export const normalisedMessage = (message: string): string =>
  NOISE.reduce(
    (text, [noise, mark]) => text.replace(noise, mark),
    message.replace(/\u001b\[[0-9;]{0,16}m/g, '').slice(0, MAX_MESSAGE_LENGTH),
  )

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
    .flatMap(({ file, name, message, separator = ' > ' }) => {
      const relative = relativeFileOf(file)
      return relative === undefined ? [] : [{ test: `${relative}${separator}${name}`, message }]
    })
    .filter(({ test }) => isBoundedTestId(test))
    // Dev-lead F2: by id, so a red run keeps the same failures whatever order vitest reports them in.
    .sort(byTestId)
    .slice(0, MAX_FAILURES)
  // A run with no failure keeps the verified-fact:1 shape: no failures field.
  return kept.length === 0
    ? {}
    : { failures: kept.map(({ test, message }) => ({ test, fingerprint: fingerprintOf(normalisedMessage(message)) })) }
}
