import { vi } from 'vitest'

// The step module registers its Given/When/Then at import time, which throws outside a cucumber
// run; that registration is a side effect this test does not exercise, so it is stubbed here.
vi.mock('@cucumber/cucumber', () => ({ Given: () => {}, Then: () => {}, When: () => {} }))

import { describe, expect, it } from 'vitest'
import { cucumberScenarioCountsOf, vitestCountsOf } from '../steps/fact-capture.steps'

// #262 S20: the counts the fact-capture scenario asserts over each report at the fixed path.
// The scenario only ever sees the repository's own reports; these cases pin the rule the
// scenario's assertions rest on, over reports it never sees.

const passingVitestReport = JSON.stringify({
  numTotalTests: 3,
  numPassedTests: 3,
  numFailedTests: 0,
  numFailedTestSuites: 0,
  success: true,
})

describe('vitestCountsOf', () => {
  it('counts a passing report', () => {
    expect(vitestCountsOf(passingVitestReport)).toEqual({ passed: 3, total: 3 })
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['a JSON array', '[]'],
    ['null', 'null'],
    ['a report with no numTotalTests', JSON.stringify({ numPassedTests: 3, numFailedTests: 0, numFailedTestSuites: 0, success: true })],
    ['a report with no numPassedTests', JSON.stringify({ numTotalTests: 3, numFailedTests: 0, numFailedTestSuites: 0, success: true })],
    ['a report with no numFailedTests', JSON.stringify({ numTotalTests: 3, numPassedTests: 3, numFailedTestSuites: 0, success: true })],
    ['a report with no numFailedTestSuites', JSON.stringify({ numTotalTests: 3, numPassedTests: 3, numFailedTests: 0, success: true })],
    ['a report with no success', JSON.stringify({ numTotalTests: 3, numPassedTests: 3, numFailedTests: 0, numFailedTestSuites: 0 })],
    ['a failing run', JSON.stringify({ numTotalTests: 3, numPassedTests: 2, numFailedTests: 1, numFailedTestSuites: 1, success: false })],
    ['a failed test', JSON.stringify({ numTotalTests: 3, numPassedTests: 2, numFailedTests: 1, numFailedTestSuites: 0, success: true })],
    ['a failed suite', JSON.stringify({ numTotalTests: 3, numPassedTests: 3, numFailedTests: 0, numFailedTestSuites: 1, success: true })],
    ['a run that passed fewer than it ran', JSON.stringify({ numTotalTests: 3, numPassedTests: 2, numFailedTests: 0, numFailedTestSuites: 0, success: true })],
    ['a run that ran no test', JSON.stringify({ numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, numFailedTestSuites: 0, success: true })],
    ['a negative count', JSON.stringify({ numTotalTests: -1, numPassedTests: -1, numFailedTests: 0, numFailedTestSuites: 0, success: true })],
  ])('refuses %s', (_case, text) => {
    expect(vitestCountsOf(text)).toBeNull()
  })
})

const feature = (statuses: readonly string[]): string =>
  JSON.stringify([
    {
      uri: 'features/a.feature',
      elements: statuses.map((status) => ({ name: 'a scenario', steps: [{ name: 'a step', result: { status } }] })),
    },
  ])

describe('cucumberScenarioCountsOf', () => {
  it('counts the scenarios of every feature', () => {
    const two = JSON.parse(feature(['passed', 'passed'])) as readonly unknown[]
    const one = JSON.parse(feature(['passed'])) as readonly unknown[]
    expect(cucumberScenarioCountsOf(JSON.stringify([...two, ...one]))).toEqual({ scenarios: 3, failed: 0 })
  })

  it('counts a scenario whose steps did not all pass as failed', () => {
    expect(cucumberScenarioCountsOf(feature(['passed', 'failed']))).toEqual({ scenarios: 2, failed: 1 })
  })

  it('counts an empty suite as no scenario', () => {
    expect(cucumberScenarioCountsOf('[]')).toEqual({ scenarios: 0, failed: 0 })
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['a JSON object', '{}'],
    ['a feature with no elements', JSON.stringify([{ uri: 'features/a.feature' }])],
    ['a scenario with no steps', JSON.stringify([{ uri: 'features/a.feature', elements: [{ name: 'a scenario' }] }])],
  ])('refuses %s', (_case, text) => {
    expect(cucumberScenarioCountsOf(text)).toBeNull()
  })
})