import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loopingStepsOf, runsOf } from '@agent-flow/core/drift'
import type { ContractError } from '@agent-flow/core/contracts'
import { buildSnapshot } from '@agent-flow/core/snapshot'

export const DETECTORS = ['out_of_scope', 'added_step', 'out_of_spec', 'loop'] as const
export type Detector = (typeof DETECTORS)[number]

export type VerdictItem = {
  readonly id: string
  readonly source: string
  readonly secondsUntilShown: number | null
  readonly falsePositive: boolean
}

export type DetectorVerdict = {
  readonly count: number
  readonly items: readonly VerdictItem[]
}

export type Verdict = {
  readonly detectors: Readonly<Record<Detector, DetectorVerdict>>
  readonly drop: readonly Detector[]
  // The errors the snapshot read from the captured files (the #240 barrier, Dev-lead F2): a verdict
  // carrying any is a failed verdict, never a clean zero-count run. Core reports a missing plan.json
  // as `is missing` and a malformed one as `is not valid JSON`.
  readonly errors: readonly ContractError[]
}

// The rule the zero bar rests on (drift-e2e/S2): a detector is named for dropping exactly when one
// of its items is judged a false positive.
export const detectorsNamedOf = (detectors: Readonly<Record<Detector, DetectorVerdict>>): readonly Detector[] =>
  DETECTORS.filter((detector) => detectors[detector].items.some(({ falsePositive }) => falsePositive))

// One line of the run's verified-facts.jsonl as the verdict reads it: a JSON line carrying its step.
// A line that does not parse, or carries no step, confirms nothing, as in the loop counter
// (core/src/drift/loop.ts:17-28). The capture host's record lives in host state, outside the run's
// directory, so the verdict reads the lines as captured; core still validates each line's shape when
// it counts the streak.
type FactLine = { readonly step: string; readonly text: string; readonly at: string | null }

const parseFactLine = (line: string): FactLine | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const { step, at } = parsed as { readonly step?: unknown; readonly at?: unknown }
  if (typeof step !== 'string') return null
  return { step, text: line, at: typeof at === 'string' ? at : null }
}

const factLinesOf = (text: string): readonly FactLine[] =>
  text
    .split('\n')
    .map(parseFactLine)
    .filter((line): line is FactLine => line !== null)

// The first line after which each looping step shows as Looping, in file order: core's loop counter
// marks the step from that line's streak (loopingStepsOf, core/src/drift/loop.ts:46-70).
const shownLineOf = (lines: readonly FactLine[]): ReadonlyMap<string, number> => {
  const shown = new Map<string, number>()
  for (let index = 0; index < lines.length; index += 1) {
    const marked = loopingStepsOf(runsOf(lines.slice(0, index + 1).map(({ step, text }) => ({ step, text }))))
    for (const step of marked) if (!shown.has(step)) shown.set(step, index)
  }
  return shown
}

// The seconds from the run start to one line's `at`: null when the line carries no usable instant
// (no `at`, a null `at`, or one that does not parse).
const secondsOf = (at: string | null | undefined, runStart: Date): number | null => {
  const milliseconds = at === undefined || at === null ? Number.NaN : Date.parse(at)
  return Number.isFinite(milliseconds) ? Math.round((milliseconds - runStart.getTime()) / 1000) : null
}

const secondsUntilLoopedOf = (lines: readonly FactLine[], runStart: Date): ReadonlyMap<string, number | null> =>
  new Map([...shownLineOf(lines)].map(([step, index]) => [step, secondsOf(lines[index]?.at, runStart)]))

// The run directory holds the captured files under their capture names; an absent file is an absent
// input, as SnapshotFiles treats it (plan.json, standard-steps.json, scope-runs.jsonl, git-changes,
// the .feature diff QA saved, verified-facts.jsonl).
const textOf = (dir: string, name: string): string | undefined =>
  existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined

// The verdict of one run directory: the captured files it holds, read by core's snapshot, counted
// per detector. The exported verdict of the helper (the #240 barrier folded the pass-through into
// it, Dev-lead F6).
export const verdictOf = (dir: string, runStart: Date, judged: ReadonlySet<string> = new Set()): Verdict => {
  const plan = textOf(dir, 'plan.json')
  const standardSteps = textOf(dir, 'standard-steps.json')
  const scopeRuns = textOf(dir, 'scope-runs.jsonl')
  const gitChanges = textOf(dir, 'git-changes')
  const featureDiff = textOf(dir, 'feature.diff')
  const facts = textOf(dir, 'verified-facts.jsonl')
  const lines = facts === undefined ? [] : factLinesOf(facts)
  const snapshot = buildSnapshot(
    {
      plan: plan ?? { unavailable: 'missing' },
      ...(standardSteps === undefined ? {} : { standardSteps }),
      ...(scopeRuns === undefined ? {} : { scopeRuns }),
      ...(gitChanges === undefined ? {} : { gitChanges }),
      ...(featureDiff === undefined ? {} : { featureDiff }),
      ...(lines.length === 0
        ? {}
        : { verifiedFacts: { entries: lines.map(({ step, text }) => ({ step, text })), unattached: [], errors: [] } }),
    },
    runStart,
  )
  const looped = secondsUntilLoopedOf(lines, runStart)
  const itemsOf = (detector: Detector): readonly VerdictItem[] =>
    detector === 'loop'
      ? snapshot.steps
          .filter(({ looping }) => looping === true)
          .map(({ id }) => ({
            id,
            source: id,
            secondsUntilShown: looped.get(id) ?? null,
            falsePositive: judged.has(id),
          }))
      : snapshot.queue
          .filter(({ origin, type }) => origin === 'detected' && type === detector)
          .map(({ id, step, text }) => ({
            id,
            source: step ?? text,
            secondsUntilShown: null,
            falsePositive: judged.has(id),
          }))
  const detectorOf = (detector: Detector): DetectorVerdict => {
    const items = itemsOf(detector)
    return { count: items.length, items }
  }
  const detectors: Readonly<Record<Detector, DetectorVerdict>> = {
    out_of_scope: detectorOf('out_of_scope'),
    added_step: detectorOf('added_step'),
    out_of_spec: detectorOf('out_of_spec'),
    loop: detectorOf('loop'),
  }
  return {
    detectors,
    drop: detectorsNamedOf(detectors),
    errors: snapshot.errors,
  }
}