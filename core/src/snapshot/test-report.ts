import { MAX_TEXT_LENGTH } from '../contracts/contract-error'

export type ParsedTestReport = {
  readonly source: 'vitest' | 'cucumber-js'
  readonly passed: number
  readonly total: number
  readonly failedSuites: number
}

// A failed test of the report: its suite file as the report names it (vitest writes an absolute
// path), its name, and its failure message text. Untrusted, kept in memory only: core's
// drift/failure.ts turns it into a relative id and a fingerprint before anything is stored.
// separator joins file and name into the test id: ' > ' for vitest (the default), ':' for a cucumber-js scenario.
export type FailedTest = { readonly file: string; readonly name: string; readonly message: string; readonly separator?: string }

export type ReadTestReportResult =
  | { readonly accepted: true; readonly report: ParsedTestReport; readonly failedTests: readonly FailedTest[] }
  | { readonly accepted: false; readonly message: string }

const refusedWith = (message: string): ReadTestReportResult => ({ accepted: false, message })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const vitestReportOf = (document: Record<string, unknown>): ParsedTestReport | null => {
  const { numTotalTests: total, numPassedTests: passed, numFailedTestSuites: failedSuites } = document
  return isCount(total) && isCount(passed) && isCount(failedSuites) && passed <= total
    ? { source: 'vitest', passed, total, failedSuites }
    : null
}

const stepStatusOf = (step: unknown): string | null =>
  isRecord(step) && isRecord(step.result) && typeof step.result.status === 'string' ? step.result.status : null

const scenarioPassedOf = (element: unknown): boolean | null => {
  if (!isRecord(element) || !Array.isArray(element.steps)) return null
  const statuses = element.steps.map(stepStatusOf)
  return statuses.includes(null) ? null : statuses.every((status) => status === 'passed')
}

const scenarioOutcomesOf = (feature: unknown): (boolean | null)[] =>
  isRecord(feature) && Array.isArray(feature.elements) ? feature.elements.map(scenarioPassedOf) : [null]

const cucumberReportOf = (features: readonly unknown[]): ParsedTestReport | null => {
  const outcomes = features.flatMap(scenarioOutcomesOf)
  return outcomes.includes(null)
    ? null
    : { source: 'cucumber-js', passed: outcomes.filter(Boolean).length, total: outcomes.length, failedSuites: 0 }
}

const isTextList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

// A failed vitest test is its suite name, its fullName and its failureMessages; any entry of another
// shape is skipped, never a refusal: the counts of the report stand on their own.
const failedTestOf =
  (file: string) =>
  (assertion: unknown): FailedTest[] =>
    isRecord(assertion) &&
    assertion.status === 'failed' &&
    typeof assertion.fullName === 'string' &&
    isTextList(assertion.failureMessages)
      ? [{ file, name: assertion.fullName, message: assertion.failureMessages.join('\n') }]
      : []

const suiteFailedTestsOf = (suite: unknown): FailedTest[] =>
  isRecord(suite) && typeof suite.name === 'string' && Array.isArray(suite.assertionResults)
    ? suite.assertionResults.flatMap(failedTestOf(suite.name))
    : []

const vitestFailedTestsOf = ({ testResults }: Record<string, unknown>): readonly FailedTest[] =>
  Array.isArray(testResults) ? testResults.flatMap(suiteFailedTestsOf) : []

// A failed cucumber-js scenario is its feature uri and its @scenario:<id> tag; the message is the
// error of its first failed step. A scenario with no such tag or step is skipped, as a malformed vitest entry is.
const scenarioIdOf = (element: Record<string, unknown>): string | undefined => {
  const tags = Array.isArray(element.tags) ? element.tags : []
  const tag = tags.map((item) => (isRecord(item) ? item.name : undefined)).find((name) => typeof name === 'string' && name.startsWith('@scenario:'))
  return typeof tag === 'string' ? tag.slice('@scenario:'.length) : undefined
}

// An accepted cucumber-js report has record elements with a steps array (cucumberReportOf refuses
// the rest), so only the uri, the tags and the error message are checked here.
const failedScenarioOf =
  (file: string) =>
  (element: unknown): FailedTest[] => {
    const { steps } = element as { steps: unknown[] }
    const name = scenarioIdOf(element as Record<string, unknown>)
    const failed = steps.find((step) => (step as { result: { status: unknown } }).result.status === 'failed') as
      | { result: { error_message?: unknown } }
      | undefined
    const message = failed?.result.error_message
    return name !== undefined && typeof message === 'string' ? [{ file, name, message, separator: ':' }] : []
  }

const cucumberFailedTestsOf = (features: readonly unknown[]): readonly FailedTest[] =>
  features.flatMap((feature) => {
    const { uri, elements } = feature as { uri: unknown; elements: unknown[] }
    return typeof uri === 'string' ? elements.flatMap(failedScenarioOf(uri)) : []
  })

const reportOf = (document: unknown): ParsedTestReport | null => {
  if (Array.isArray(document)) return cucumberReportOf(document)
  return isRecord(document) ? vitestReportOf(document) : null
}

export const readTestReport = (text: string): ReadTestReportResult => {
  if (text.length > MAX_TEXT_LENGTH) return refusedWith(`exceeds ${MAX_TEXT_LENGTH} characters`)
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return refusedWith('is not valid JSON')
  }
  const report = reportOf(document)
  return report === null
    ? refusedWith('is not a vitest or cucumber-js JSON report')
    : {
        accepted: true,
        report,
        failedTests: Array.isArray(document) ? cucumberFailedTestsOf(document) : vitestFailedTestsOf(document as Record<string, unknown>),
      }
}
