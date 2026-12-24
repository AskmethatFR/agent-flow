import { readJsonl } from '../contracts/jsonl'
import { verifiedFactsContract } from '../contracts/verified-facts'
import type { ParsedMutationReport } from './mutation-report'
import type { ParsedTestReport } from './test-report'

export type ReadFactLineResult =
  | { readonly accepted: true; readonly at: string; readonly report: ParsedTestReport | ParsedMutationReport }
  | { readonly accepted: false; readonly message: string }

const refused: ReadFactLineResult = { accepted: false, message: 'is not a verified-facts.jsonl line' }

type FactLine = {
  readonly at: string
  readonly step: string | null
  readonly tool: ParsedTestReport['source'] | ParsedMutationReport['source']
  readonly passed: number
  readonly total: number
  readonly failedSuites: number
  readonly detected: number
  readonly surviving: number
}

const reportOf = (line: FactLine): ParsedTestReport | ParsedMutationReport =>
  line.tool === 'stryker'
    ? { source: 'stryker', detected: line.detected, surviving: line.surviving }
    : { source: line.tool, passed: line.passed, total: line.total, failedSuites: line.failedSuites }

// The text is one line of verified-facts.jsonl, validated again here: an entry can be hand-made.
export const readFactLine = (text: string, step: string): ReadFactLineResult => {
  const { records, errors } = readJsonl(verifiedFactsContract, text)
  const [only] = records
  if (errors.length > 0 || records.length !== 1) return refused
  const line = only?.record as FactLine
  return line.step === step ? { accepted: true, at: line.at, report: reportOf(line) } : refused
}

// How long before the snapshot the tool ran, from the time the capture host wrote on the line. Date rolls an
// impossible day such as 02-30 over to the next month, so a time that does not read back as itself gives no age.
export const ageOf = (at: string, now: Date): string | null => {
  const ranAt = new Date(at)
  const minutes = Math.floor((now.getTime() - ranAt.getTime()) / 60_000)
  if (ranAt.toJSON() !== at || Number.isNaN(minutes)) return null
  return minutes < 1 ? 'just now' : `${minutes} min ago`
}
