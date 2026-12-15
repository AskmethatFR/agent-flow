import { vi } from 'vitest'

// The step module registers its Given/When/Then/After at import time, which throws outside a cucumber
// run; that registration is a side effect this test does not exercise, so it is stubbed here.
vi.mock('@cucumber/cucumber', () => ({ After: () => {}, Given: () => {}, Then: () => {}, When: () => {} }))

import { describe, expect, it } from 'vitest'
import { DETECTORS, detectorsNamedOf } from '../support/drift-e2e-verdict'
import type { Detector, Verdict, VerdictItem } from '../support/drift-e2e-verdict'
import { flaggedItemsOf } from '../steps/drift-e2e.steps'

// drift-e2e S2's countable half rests on one rule: a detector is named for dropping exactly when one
// of its items is a false positive, and the bar is zero flagged items on normal runs. The scenario
// only ever sees the recorded normal run, whose verdict holds no item; these cases pin the rule over
// verdicts it never sees, as fact-capture-steps.test.ts does for the fact-capture scenario's counts.

const item = (id: string, falsePositive: boolean): VerdictItem => ({
  id,
  source: id,
  secondsUntilShown: null,
  falsePositive,
})

const verdictWith = (perDetector: Partial<Record<Detector, readonly VerdictItem[]>>): Verdict => {
  const detectors = {} as Record<Detector, { readonly count: number; readonly items: readonly VerdictItem[] }>
  for (const detector of DETECTORS) {
    const items = perDetector[detector] ?? []
    detectors[detector] = { count: items.length, items }
  }
  return { detectors, drop: [], errors: [] }
}

describe('flaggedItemsOf', () => {
  it('returns the items judged false positives and nothing else, in detector order', () => {
    const verdict = verdictWith({
      out_of_scope: [item('a', false), item('b', true)],
      loop: [item('c', true)],
    })
    expect(flaggedItemsOf(verdict)).toEqual([item('b', true), item('c', true)])
  })

  it('returns no item of the verdict a normal run reads', () => {
    expect(flaggedItemsOf(verdictWith({}))).toEqual([])
  })
})

describe('detectorsNamedOf', () => {
  it('names exactly the detectors holding a flagged item, in detector order', () => {
    const verdict = verdictWith({
      added_step: [item('a', true)],
      out_of_scope: [item('b', false)],
      out_of_spec: [item('c', true)],
    })
    expect(detectorsNamedOf(verdict.detectors)).toEqual(['added_step', 'out_of_spec'])
  })

  it('names none when nothing is flagged', () => {
    expect(detectorsNamedOf(verdictWith({ loop: [item('a', false)] }).detectors)).toEqual([])
  })
})