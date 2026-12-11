import { readJsonl } from '../contracts/jsonl'
import { verifiedFactsContract } from '../contracts/verified-facts'
import type { Failure } from './failure'

// S22 (epic #213): a loop is the same test failing three captured runs in a row on one plan step with
// the same fingerprint. A run of the step without the failing test resets its streak (Q3: absence
// resets); failures on different steps never add up (loop-detection/S7).
const LOOP_RUNS = 3

// One captured run of one step: the failures its verified-fact line holds, in the line's order.
export type FactRun = { readonly step: string; readonly failures: readonly Failure[] }

type FactEntry = { readonly step: string; readonly text: string }

// The runs of the verified-facts entries, in file order. A line that is not a valid verified-facts
// entry, or whose step is not the entry's, is no run: it confirms nothing and resets nothing.
export const runsOf = (entries: readonly FactEntry[]): readonly FactRun[] => {
  const runs: FactRun[] = []
  for (const { step, text } of entries) {
    const { records, errors } = readJsonl(verifiedFactsContract, text)
    const [only] = records
    if (errors.length > 0 || records.length !== 1 || only === undefined) continue
    const line = only.record as { readonly step: string; readonly failures?: readonly Failure[] }
    if (line.step !== step) continue
    runs.push({ step, failures: line.failures ?? [] })
  }
  return runs
}

// A run states two fingerprints for one test id: it neither counts nor extends a streak.
const AMBIGUOUS = null

// Per test id, the fingerprint the run gives it, or AMBIGUOUS when the run carries two.
const failuresPerTestOf = (failures: readonly Failure[]): Map<string, string | null> => {
  const fingerprints = new Map<string, string | null>()
  for (const { test, fingerprint } of failures) {
    const seen = fingerprints.get(test)
    fingerprints.set(test, seen === undefined ? fingerprint : seen === fingerprint ? seen : AMBIGUOUS)
  }
  return fingerprints
}

// The steps a test failed LOOP_RUNS runs in a row on, with the same fingerprint. A run counts once
// per test, whatever the number of failure entries it carries (a colliding `it.each` title); a run
// carrying two fingerprints of one test neither counts nor extends a streak.
export const loopingStepsOf = (runs: readonly FactRun[]): ReadonlySet<string> => {
  const streaks = new Map<string, Map<string, { readonly fingerprint: string; readonly count: number } | null>>()
  const looping = new Set<string>()
  for (const { step, failures } of runs) {
    let perTest = streaks.get(step)
    if (perTest === undefined) {
      perTest = new Map()
      streaks.set(step, perTest)
    }
    // Q3: a test the run did not fail loses its streak; the streaks of other steps stay untouched.
    const failing = failuresPerTestOf(failures)
    for (const test of perTest.keys()) if (!failing.has(test)) perTest.delete(test)
    for (const [test, fingerprint] of failing) {
      if (fingerprint === AMBIGUOUS) {
        perTest.set(test, null)
        continue
      }
      const streak = perTest.get(test)
      const count = streak !== undefined && streak !== null && streak.fingerprint === fingerprint ? streak.count + 1 : 1
      perTest.set(test, { fingerprint, count })
      if (count >= LOOP_RUNS) looping.add(step)
    }
  }
  return looping
}
