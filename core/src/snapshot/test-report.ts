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
export type FailedTest = { readonly file: string; readonly name: string; readonly message: string }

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
    : // A cucumber-js report is an array, so it has no testResults: no failed test until slice S25.
      { accepted: true, report, failedTests: vitestFailedTestsOf(document as Record<string, unknown>) }
}
