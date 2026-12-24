import { displayStateOf } from '../agent-state/agent-state'
import type { AgentDisplayState } from '../agent-state/agent-state'
import { MAX_TEXT_LENGTH, capErrors } from '../contracts/contract-error'
import type { ContractError } from '../contracts/contract-error'
import { readLocatedDecisions } from '../contracts/decisions'
import type { Decision } from '../contracts/decisions'
import { firstViolation, readJsonl } from '../contracts/jsonl'
import type { JsonlContract } from '../contracts/jsonl'
import type { PlanStep } from '../contracts/plan'
import { requestsContract } from '../contracts/requests'
import { responseIdsOf, responsesContract } from '../contracts/responses'
import { verifiedFactsContract } from '../contracts/verified-facts'
import { DRIFT_ID_PREFIX, driftOf } from '../drift/drift'
import { loopingStepsOf, runsOf } from '../drift/loop'
import { outOfScopeChangesOf } from '../drift/out-of-scope'
import { scenarioDriftOf } from '../drift/scenario-diff'
import { lostBaseOf, scopeRecordOf, scopeTamperOf, wideningOf } from '../drift/scope-record'
import { standardTitlesOf } from '../drift/standard-steps'
import { readPlanFile, unavailableError, unavailableErrors } from './agent-flow-file'
import { agentsOf, modelsOf } from './agents'
import type { AgentRow, RoleContext } from './agents'
import type { AgentFlowFile, FileUnavailable } from './agent-flow-file'
import { readCiStatus } from './ci-status'
import type { CiState } from './ci-status'
import { ageOf, readFactLine } from './fact-line'
import { isLongWait, waitingLabelOf } from './queued-request'
import type { QueuedRequest } from './queued-request'
import { mutationLabelOf, readMutationReport } from './mutation-report'
import type { ParsedMutationReport } from './mutation-report'
import { observedStepsOf } from './observed'
import type { ObservedEntry } from './observed'
import { summaryOf } from './summary'
import type { SnapshotSummary } from './summary'
import { readTestReport } from './test-report'
import type { ParsedTestReport } from './test-report'
import { instantOf, timeSpentOf, waitingTimeFrom } from './time-spent'
import type { TimeSpent } from './time-spent'
import { verdictOf } from './verdict'

export const MAX_DECISIONS_PER_STEP = 50
export const MAX_REPORTS_PER_BUILD = 200
export const MAX_UNATTACHED_FACTS = 50
export const MAX_QUEUED_REQUESTS = 50
const MAX_BRANCH_LENGTH = 200

const UNSAFE_BRANCH_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x206f],
  [0xfeff, 0xfeff],
  [0xe0000, 0xe007f],
]

const unsafeBranchCodePoint = (codePoint: number): boolean =>
  UNSAFE_BRANCH_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high)

const safeBranchCodePointsOf = (branch: string): string[] => {
  const kept: string[] = []
  for (const character of branch) {
    if (!unsafeBranchCodePoint(character.codePointAt(0) ?? 0)) kept.push(character)
  }
  return kept
}

const branchOf = (branch: string | null | undefined): string | null => {
  if (typeof branch !== 'string') return null
  const codePoints = safeBranchCodePointsOf(branch)
  if (codePoints.length === 0) return null
  return codePoints.length > MAX_BRANCH_LENGTH
    ? `${codePoints.slice(0, MAX_BRANCH_LENGTH - 1).join('')}\u2026`
    : codePoints.join('')
}

const branchFieldsOf = (branch: string | null | undefined): Pick<Snapshot, 'worktreeBranch'> =>
  branch === undefined ? {} : { worktreeBranch: branchOf(branch) }

export type { AgentFlowFile, FileUnavailable }

export type OffsetMinutesAt = (instant: number) => number | null

export type AgentStatusUnavailable = { readonly unavailable: 'host-error' }

type StepReport = {
  readonly step: string
  readonly text: string
}

export type TestReport = StepReport

export type MutationReport = StepReport

export type VerifiedFactEntry = StepReport

export type SnapshotFiles = {
  readonly plan: AgentFlowFile
  // The worktree's checked-out branch as the daemon read it; untrusted text, bounded by branchOf.
  readonly worktreeBranch?: string | null
  readonly decisions?: AgentFlowFile
  readonly testReports?: readonly TestReport[]
  readonly mutationReports?: readonly MutationReport[]
  readonly verifiedFacts?: FactEntries
  readonly ciStatus?: string
  readonly unattachedEntries?: readonly string[]
  readonly requests?: AgentFlowFile
  readonly responses?: AgentFlowFile
  // The operator's standard-steps.json, outside every worktree (drift-items.md, R-C).
  readonly standardSteps?: AgentFlowFile
  // The daemon's record of the drift answers sent from the panel, outside the worktree (drift-approval.md).
  readonly answerRecord?: AgentFlowFile
  // The writer runs the host recorded (scope-runs.md), and the -z output of the git diff the daemon ran from the
  // merge-base of HEAD and the recorded target ref; without both, no path is listed out of scope.
  readonly scopeRuns?: AgentFlowFile
  // The worktree's scope.json: only checked against the record, never the scope that applies.
  readonly scopeFile?: AgentFlowFile
  readonly gitChanges?: string
  readonly baseLost?: boolean
  readonly untrackedChanges?: string
  // The .feature diff git gave from the same merge-base, whole files as context; its changed scenarios are listed.
  readonly featureDiff?: string
  // The Paseo timeline entries read for a plan-less workspace, passed untouched: only sub-agent launches become steps.
  readonly observed?: readonly ObservedEntry[]
  // The host's offset from UTC in minutes at an instant, positive east of UTC; without it no entry shows a time.
  readonly offsetMinutesAt?: OffsetMinutesAt
}

export type FactEntries = {
  readonly entries: readonly VerifiedFactEntry[]
  readonly unattached: readonly string[]
  readonly errors: readonly ContractError[]
}

const recordFile = 'verified-facts-record'

// The lines of the capture host's record, compared as lines, never as bytes: a record appended
// after a hand edit can start with a separator (verified-facts.md S17). Each line is counted: a copy
// confirms one fact line only (verified-facts.md S18).
const recordedLinesOf = (record: AgentFlowFile): Map<string, number> => {
  const counts = new Map<string, number>()
  if (typeof record === 'string') {
    for (const line of record.split('\n')) counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  return counts
}

// Each valid line the record holds keeps its own text, in file order: an attached line becomes a
// step-level entry, a step: null line goes to unattached, the input of
// SnapshotFiles.unattachedEntries. A valid line the record does not hold gives one error at its line.
export const factEntriesOf = (file: AgentFlowFile, record: AgentFlowFile): FactEntries => {
  if (typeof file !== 'string') {
    return { entries: [], unattached: [], errors: unavailableErrors(verifiedFactsContract.file, file) }
  }
  const lines = file.split('\n')
  const { records, errors } = readJsonl(verifiedFactsContract, file)
  const recorded = recordedLinesOf(record)
  const entries: VerifiedFactEntry[] = []
  const unattached: string[] = []
  const unconfirmed: ContractError[] = []
  for (const { record: parsed, location } of records) {
    const { step } = parsed as { step: string | null }
    const text = lines[location - 1] as string
    const copies = recorded.get(text) ?? 0
    if (copies === 0) {
      unconfirmed.push({ file: verifiedFactsContract.file, location, field: null, message: 'is not confirmed by the capture host' })
      continue
    }
    recorded.set(text, copies - 1)
    if (step === null) unattached.push(text)
    else entries.push({ step, text })
  }
  const recordErrors = typeof record === 'string' ? [] : unavailableErrors(recordFile, record)
  return { entries, unattached, errors: [...errors, ...recordErrors, ...capErrors(verifiedFactsContract.file, unconfirmed)] }
}

export type { QueuedRequest }

export type Queue = {
  readonly queue: readonly QueuedRequest[]
  readonly omittedRequests: number
  readonly requestsUnreadable: boolean
  readonly errors: readonly ContractError[]
}

type RawRequest = Omit<QueuedRequest, 'options' | 'waitingTime' | 'stepTitle' | 'longWait' | 'origin'> & {
  readonly at: string
  readonly options?: readonly string[]
}

type Answers = { readonly ids: ReadonlySet<string>; readonly errors: readonly ContractError[] }

// Only the ids of the valid answers matter: a request is answered once its id is among them, so a
// second answer, or an answer to no request, changes nothing and is no error. A bad line is an error
// and answers nothing. A responses file that is not text answers nothing: missing is no error, any
// other state is one error and the queue stays visible.
const answersOf = (responses: AgentFlowFile): Answers => {
  if (typeof responses !== 'string') {
    return { ids: new Set(), errors: unavailableErrors(responsesContract.file, responses) }
  }
  const { records, errors } = readJsonl(responsesContract, responses)
  return { ids: responseIdsOf(records), errors }
}

type QueueReading = Queue & { readonly pendingByStep: ReadonlyMap<string, number> }

// Oldest first: each instant is parsed once, before the sort, never in the comparator. A request whose
// instant is not readable sorts last, and Infinity - Infinity is NaN, which Array.sort counts as a tie
// (file order, the sort being stable).
const readQueue = (requests: AgentFlowFile, responses: AgentFlowFile, now: Date): QueueReading => {
  if (typeof requests !== 'string') {
    return {
      queue: [],
      omittedRequests: 0,
      requestsUnreadable: requests.unavailable !== 'missing',
      errors: unavailableErrors(requestsContract.file, requests),
      pendingByStep: new Map(),
    }
  }
  const { records, errors } = readJsonl(requestsContract, requests)
  const answers = answersOf(responses)
  // Q4: drift: ids belong to computed drift items; an agent request taking one would share its key and its answer.
  // The error never echoes the id.
  const reserved: ContractError[] = []
  const allowed = records.filter(({ record, location }) => {
    if (!(record as RawRequest).id.startsWith(DRIFT_ID_PREFIX)) return true
    reserved.push({ file: requestsContract.file, location, field: 'id', message: `uses the reserved prefix ${DRIFT_ID_PREFIX}` })
    return false
  })
  const pending = allowed
    .filter(({ record }) => !answers.ids.has((record as RawRequest).id))
    .map(({ record }) => {
      const { at, options, ...request } = record as RawRequest
      const raisedAt = instantOf(at)
      const waited = waitingTimeFrom(raisedAt, now)
      const waitingTime: TimeSpent | null =
        waited === null ? null : { milliseconds: waited.milliseconds, label: waitingLabelOf(waited.milliseconds) }
      const queued: QueuedRequest = {
        ...request,
        options: options ?? [],
        waitingTime,
        ...(isLongWait(waitingTime) ? { longWait: true } : {}),
        origin: 'request',
      }
      return { queued, sortKey: raisedAt ?? Number.POSITIVE_INFINITY }
    })
    .sort((a, b) => a.sortKey - b.sortKey)
    .map(({ queued }) => queued)
  const pendingByStep = new Map<string, number>()
  for (const { step } of pending) {
    if (step !== null) pendingByStep.set(step, (pendingByStep.get(step) ?? 0) + 1)
  }
  // The cap comes after the sort and the answers: the oldest pending requests are kept, the rest counted.
  // Each file is capped at MAX_ERRORS + 1: the requests file once its reserved-id errors join its line errors.
  const omittedRequests = Math.max(0, pending.length - MAX_QUEUED_REQUESTS)
  return {
    queue: pending.slice(0, MAX_QUEUED_REQUESTS),
    omittedRequests,
    requestsUnreadable: requests.length > MAX_TEXT_LENGTH,
    errors: [...capErrors(requestsContract.file, [...errors, ...reserved]), ...answers.errors],
    pendingByStep,
  }
}

export const queueOf = (requests: AgentFlowFile, responses: AgentFlowFile, now: Date): Queue => {
  const reading = readQueue(requests, responses, now)
  return {
    queue: reading.queue,
    omittedRequests: reading.omittedRequests,
    requestsUnreadable: reading.requestsUnreadable,
    errors: reading.errors,
  }
}

const pendingCountsWithDrift = (
  pendingByStep: ReadonlyMap<string, number>,
  drift: readonly QueuedRequest[],
): ReadonlyMap<string, number> => {
  const counts = new Map(pendingByStep)
  for (const { step } of drift) {
    if (step !== null) counts.set(step, (counts.get(step) ?? 0) + 1)
  }
  return counts
}

// #349: each queue item attached to a plan step carries that step's title; none when it has no such step.
const withStepTitles = (items: readonly QueuedRequest[], steps: readonly PlanStep[]): readonly QueuedRequest[] => {
  const titles = new Map(steps.map(({ id, title }) => [id, title]))
  return items.map((item) => {
    const stepTitle = item.step === null ? undefined : titles.get(item.step)
    return stepTitle === undefined ? item : { ...item, stepTitle }
  })
}

export type SnapshotDecision = {
  readonly title: string
  readonly why: string
  readonly rejected: readonly string[]
  readonly role: string
  readonly model?: string | null
  readonly kind?: Decision['kind']
  readonly confidence: 'high' | 'medium' | 'low'
  readonly at?: string | null
}

export type SnapshotFact = {
  readonly origin: 'verified' | 'declared' | 'observed' | 'contradicted'
  readonly source: string
  readonly label: string
  // #381: how long before the snapshot the tool ran; absent when no host-recorded run time is usable.
  readonly age?: string
}

export type CiFact = {
  readonly origin: 'verified'
  readonly source: string
  readonly headCommit: string
  readonly state: CiState
}

export type SnapshotStep = {
  readonly id: string
  readonly title: string
  readonly role: string
  readonly status: 'todo' | 'in_progress' | 'done'
  readonly origin: 'planned' | 'proposed' | 'observed'
  readonly timeSpent: TimeSpent | null
  readonly decisions: readonly SnapshotDecision[]
  readonly omittedDecisions: number
  readonly facts: readonly SnapshotFact[]
  readonly omittedFacts: number
  readonly ranTool: boolean
  // S22 (epic #213): true when the same test failed three captured runs in a row on this step with
  // the same fingerprint (drift/loop.ts); the key is absent when the step does not loop.
  readonly looping?: boolean
  // #348: pending items attached to this step, beyond the queue cap; absent when the count is zero.
  readonly pendingCount?: number
}

export type CurrentAgent = {
  readonly role: string
  readonly state: AgentDisplayState
}

export type Snapshot = {
  readonly issue: string | null
  readonly title: string | null
  // #380: absent from older readers; null when no branch could be read.
  readonly worktreeBranch?: string | null
  readonly verdict?: string
  // #396: additive and optional — the phone summary, absent when no plan is readable.
  readonly summary?: SnapshotSummary
  readonly scenarios?: { readonly green: number; readonly total: number }
  readonly steps: readonly SnapshotStep[]
  readonly stepSource?: 'observed'
  readonly currentStepId: string | null
  // #379: additive and optional — absent without a step in progress; proposed steps count in the total.
  readonly stepPosition?: string
  readonly currentAgent: CurrentAgent | null
  // The Agents card rows (#355): absent when no plan is readable.
  readonly agents?: readonly AgentRow[]
  readonly ci: CiFact | null
  readonly unattachedFacts: readonly SnapshotFact[]
  readonly omittedUnattachedFacts: number
  readonly queue: readonly QueuedRequest[]
  readonly omittedRequests: number
  readonly pendingTotal?: number
  readonly requestsUnreadable: boolean
  readonly errors: readonly ContractError[]
}

type ScenarioCount = NonNullable<Snapshot['scenarios']>

const declaredFactOf = (decision: SnapshotDecision): SnapshotFact => ({
  origin: 'declared',
  source: decisionsFile,
  label: decision.title,
})

const runFailedSuffixOf = ({ passed, total, failedSuites }: ParsedTestReport): string =>
  passed === total && failedSuites > 0 ? ', run failed' : ''

const verifiedFactOf = (report: ParsedTestReport): SnapshotFact => ({
  origin: 'verified',
  source: report.source,
  label: `${report.passed} of ${report.total} passed${runFailedSuffixOf(report)}`,
})

const testRunFailed = ({ passed, total, failedSuites }: ParsedTestReport): boolean => passed < total || failedSuites > 0

const contradictedFactOf = (fact: SnapshotFact): SnapshotFact => ({
  origin: 'contradicted',
  source: fact.source,
  label: `Marked done, but the latest run failed: ${fact.label}`,
})

const contradictedFactsOf = (status: PlanStep['status'], verified: readonly VerifiedFact[]): readonly SnapshotFact[] => {
  if (status !== 'done') return []
  const latestBySource = new Map<string, VerifiedFact>()
  for (const entry of verified) latestBySource.set(entry.fact.source, entry)
  return [...latestBySource.values()].filter(({ failed }) => failed).map(({ fact }) => contradictedFactOf(fact))
}

const mutationFactOf = (report: ParsedMutationReport): SnapshotFact => ({
  origin: 'verified',
  source: report.source,
  label: mutationLabelOf(report),
})

const latestVerifiedFacts = (
  stepId: string,
  verified: readonly VerifiedFact[],
): { readonly kept: readonly VerifiedFact[]; readonly omitted: number } => {
  const facts = verified.filter((entry) => entry.step === stepId)
  const omitted = Math.max(0, facts.length - MAX_DECISIONS_PER_STEP)
  return { kept: facts.slice(omitted), omitted }
}

const toSnapshotStep = (
  step: PlanStep,
  now: Date,
  { decisions, omitted }: StepDecisions,
  verified: readonly VerifiedFact[],
  ranSteps: ReadonlySet<string>,
  looping: ReadonlySet<string>,
  pendingByStep: ReadonlyMap<string, number>,
): SnapshotStep => {
  const { kept, omitted: omittedFacts } = latestVerifiedFacts(step.id, verified)
  const contradicted = contradictedFactsOf(step.status, kept)
  const pendingCount = pendingByStep.get(step.id)
  return {
    id: step.id,
    title: step.title,
    role: step.role,
    status: step.status,
    origin: step.origin,
    timeSpent: timeSpentOf(step, now),
    decisions,
    omittedDecisions: omitted,
    facts: [
      ...decisions.map(declaredFactOf),
      ...kept.map(({ fact }) => fact),
      ...contradicted,
    ],
    omittedFacts,
    ranTool: ranSteps.has(step.id),
    ...(looping.has(step.id) ? { looping: true } : {}),
    ...(pendingCount === undefined ? {} : { pendingCount }),
  }
}

const startOf = (step: PlanStep): number => instantOf(step.startedAt) ?? Number.NEGATIVE_INFINITY

const currentStepOf = (steps: readonly PlanStep[]): PlanStep | null => {
  let current: PlanStep | null = null
  let currentStart = Number.NEGATIVE_INFINITY
  for (const step of steps) {
    if (step.status !== 'in_progress') continue
    const start = startOf(step)
    if (current === null || start > currentStart) {
      current = step
      currentStart = start
    }
  }
  return current
}

const stepPositionFieldOf = (steps: readonly PlanStep[], current: PlanStep | null): Pick<Snapshot, 'stepPosition'> => {
  if (current === null) return {}
  const index = steps.findIndex(({ id }) => id === current.id)
  return { stepPosition: `Step ${index + 1}/${steps.length}` }
}

const currentAgentOf = (
  step: PlanStep | null,
  agentStatus: string | undefined,
): CurrentAgent | null =>
  step === null || agentStatus === undefined
    ? null
    : { role: step.role, state: displayStateOf(agentStatus) }

const agentStateMessages: Record<AgentStatusUnavailable['unavailable'], string> = {
  'host-error': 'cannot be read from the host',
}

const agentStateError = ({ unavailable }: AgentStatusUnavailable): ContractError => ({
  file: 'agent-state',
  location: null,
  field: null,
  message: agentStateMessages[unavailable],
})

const isStatusUnavailable = (
  agentStatus: string | AgentStatusUnavailable | undefined,
): agentStatus is AgentStatusUnavailable =>
  typeof agentStatus === 'object' && agentStatus !== null && agentStatus.unavailable === 'host-error'

const decisionsFile = 'decisions.jsonl'

type StepDecisions = { readonly decisions: SnapshotDecision[]; omitted: number }

const emptyStepDecisions = (): StepDecisions => ({ decisions: [], omitted: 0 })

type GroupedDecisions = {
  readonly perStep: readonly { readonly step: PlanStep; readonly bucket: StepDecisions }[]
  readonly models: ReadonlyMap<string, string>
  readonly errors: readonly ContractError[]
}

const localClockOf = (instant: number, offsetMinutes: number): string => {
  const shifted = new Date(instant + offsetMinutes * 60_000)
  const hours = String(shifted.getUTCHours()).padStart(2, '0')
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

const localTimeOf = (at: string, offsetMinutesAt: OffsetMinutesAt | undefined): string | null => {
  if (offsetMinutesAt === undefined) return null
  const instant = instantOf(at)
  if (instant === null) return null
  const offsetMinutes = offsetMinutesAt(instant)
  if (offsetMinutes === null || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 1440) return null
  return localClockOf(instant, offsetMinutes)
}

const snapshotDecisionOf = (decision: Decision, offsetMinutesAt: OffsetMinutesAt | undefined): SnapshotDecision => ({
  title: decision.title,
  why: decision.why,
  rejected: decision.rejected ?? [],
  role: decision.role,
  model: decision.model ?? null,
  kind: decision.kind,
  confidence: decision.confidence,
  at: localTimeOf(decision.at, offsetMinutesAt),
})

const groupDecisions = (
  steps: readonly PlanStep[],
  file: AgentFlowFile | undefined,
  offsetMinutesAt: OffsetMinutesAt | undefined,
): GroupedDecisions => {
  const buckets = steps.map((step) => ({ step, bucket: emptyStepDecisions() }))
  const grouped = new Map(buckets.map(({ step, bucket }) => [step.id, bucket] as const))
  if (file === undefined) return { perStep: buckets, models: new Map(), errors: [] }
  if (typeof file !== 'string') {
    const errors = file.unavailable === 'missing' ? [] : [unavailableError(decisionsFile, file.unavailable)]
    return { perStep: buckets, models: new Map(), errors }
  }
  const { entries, errors } = readLocatedDecisions(file)
  const orphans: ContractError[] = []
  for (const { decision, location } of entries) {
    const bucket = grouped.get(decision.step)
    if (bucket === undefined) {
      orphans.push({ file: decisionsFile, location, field: 'step', message: 'is not a step of plan.json' })
      continue
    }
    if (bucket.decisions.length === MAX_DECISIONS_PER_STEP) {
      bucket.omitted += 1
      continue
    }
    bucket.decisions.push(snapshotDecisionOf(decision, offsetMinutesAt))
  }
  return {
    perStep: buckets,
    models: modelsOf(entries.map(({ decision }) => decision)),
    errors: [...errors, ...capErrors(decisionsFile, orphans)],
  }
}

const testReportFile = 'test-report'
const mutationReportFile = 'mutation-report'
const verifiedFactEntryLabel = 'verified-fact'

type VerifiedFact = {
  readonly step: string
  readonly fact: SnapshotFact
  readonly failed: boolean
  readonly scenarios?: ScenarioCount
}

type ReadReports = {
  readonly ranSteps: readonly string[]
  readonly verified: readonly VerifiedFact[]
  readonly errors: readonly ContractError[]
}

type ReportOutcome = { readonly verified: VerifiedFact } | { readonly error: ContractError }

type FactReading =
  | { readonly fact: SnapshotFact; readonly failed: boolean; readonly scenarios?: ScenarioCount }
  | { readonly message: string }

type ReportReader = (text: string, step: string) => FactReading

const readTestReportFact: ReportReader = (text) => {
  const result = readTestReport(text)
  return result.accepted
    ? { fact: verifiedFactOf(result.report), failed: testRunFailed(result.report) }
    : { message: result.message }
}

const readMutationReportFact: ReportReader = (text) => {
  const result = readMutationReport(text)
  return result.accepted ? { fact: mutationFactOf(result.report), failed: false } : { message: result.message }
}

const factLineReaderAt = (now: Date): ReportReader => (text, step) => {
  const result = readFactLine(text, step)
  if (!result.accepted) return { message: result.message }
  const { at, report } = result
  const fact = report.source === 'stryker' ? mutationFactOf(report) : verifiedFactOf(report)
  const failed = report.source !== 'stryker' && testRunFailed(report)
  const age = ageOf(at, now)
  return {
    fact: age === null ? fact : { ...fact, age },
    failed,
    ...(report.source === 'cucumber-js' ? { scenarios: { green: report.passed, total: report.total } } : {}),
  }
}

const outcomeOfReport = (
  file: string,
  read: ReportReader,
  stepIds: ReadonlySet<string>,
  { step, text }: StepReport,
  location: number,
): ReportOutcome => {
  if (!stepIds.has(step)) {
    return { error: { file, location, field: 'step', message: 'is not a step of plan.json' } }
  }
  const reading = read(text, step)
  if ('message' in reading) {
    return { error: { file, location, field: null, message: reading.message } }
  }
  return {
    verified: {
      step,
      fact: reading.fact,
      failed: reading.failed,
      ...(reading.scenarios === undefined ? {} : { scenarios: reading.scenarios }),
    },
  }
}

const boundErrorsOf = (file: string, skipped: number): readonly ContractError[] =>
  skipped === 0
    ? []
    : [
        {
          file,
          location: null,
          field: null,
          message: `too many reports, only the last ${MAX_REPORTS_PER_BUILD} are read`,
        },
      ]

const readReports = (
  file: string,
  read: ReportReader,
  steps: readonly PlanStep[],
  reports: readonly StepReport[],
): ReadReports => {
  const stepIds = new Set(steps.map((step) => step.id))
  const skipped = Math.max(0, reports.length - MAX_REPORTS_PER_BUILD)
  const window = reports.slice(skipped)
  const outcomes = window.map((report, index) => outcomeOfReport(file, read, stepIds, report, skipped + index + 1))
  return {
    ranSteps: window.map(({ step }) => step),
    verified: outcomes.filter((outcome) => 'verified' in outcome).map((outcome) => outcome.verified),
    errors: [
      ...boundErrorsOf(file, skipped),
      ...capErrors(
        file,
        outcomes.filter((outcome) => 'error' in outcome).map((outcome) => outcome.error),
      ),
    ],
  }
}

const unattachedEntryFile = 'unattached-entry'

// The shape validateVerifiedFacts guarantees, narrowed to what core reads: the tool and its counts.
type UnattachedEntry =
  | {
      readonly tool: 'vitest' | 'cucumber-js'
      readonly step: string | null
      readonly passed: number
      readonly total: number
      readonly failedSuites: number
    }
  | { readonly tool: 'stryker'; readonly step: string | null; readonly detected: number; readonly surviving: number }

type EntryOutcome = { readonly fact: SnapshotFact } | { readonly error: ContractError }

const entryError = (location: number, field: string | null, message: string): EntryOutcome => ({
  error: { file: unattachedEntryFile, location, field, message },
})

const factOfEntry = (entry: UnattachedEntry): SnapshotFact =>
  entry.tool === 'stryker'
    ? {
        origin: 'verified',
        source: entry.tool,
        label: mutationLabelOf({ source: entry.tool, detected: entry.detected, surviving: entry.surviving }),
      }
    : verifiedFactOf({
        source: entry.tool,
        passed: entry.passed,
        total: entry.total,
        failedSuites: entry.failedSuites,
      })

// verifiedFactsContract always sets its recordRule; the shared JsonlContract type leaves it optional.
const { schema: entrySchema, recordRule: entryRule } = verifiedFactsContract as Required<
  Pick<JsonlContract, 'schema' | 'recordRule'>
>

// readJsonl's check of one line, run on the document already parsed. readJsonl splits on '\n'
// and drops one trailing empty line, so a '\n' before the last character makes more than one line.
const isVerifiedFactsLine = (text: string, document: unknown): boolean =>
  !text.slice(0, -1).includes('\n') &&
  firstViolation(entrySchema, document) === undefined &&
  entryRule(document) === undefined

// Each entry is parsed once (CWE-400): the line check reuses that document.
const outcomeOfEntry = (text: string, location: number): EntryOutcome => {
  if (text.length > MAX_TEXT_LENGTH) return entryError(location, null, `exceeds ${MAX_TEXT_LENGTH} characters`)
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return entryError(location, null, 'is not valid JSON')
  }
  if (!isVerifiedFactsLine(text, document)) {
    return entryError(location, null, 'is not a verified-facts.jsonl entry')
  }
  const entry = document as UnattachedEntry
  return entry.step === null ? { fact: factOfEntry(entry) } : entryError(location, 'step', 'must be null')
}

type ReadUnattached = {
  readonly facts: readonly SnapshotFact[]
  readonly omitted: number
  readonly errors: readonly ContractError[]
}

// At most MAX_UNATTACHED_FACTS errors, under MAX_ERRORS: no capErrors needed.
const readUnattached = (entries: readonly string[]): ReadUnattached => {
  const omitted = Math.max(0, entries.length - MAX_UNATTACHED_FACTS)
  const outcomes = entries.slice(omitted).map((text, index) => outcomeOfEntry(text, omitted + index + 1))
  return {
    facts: outcomes.filter((outcome) => 'fact' in outcome).map((outcome) => outcome.fact),
    omitted,
    errors: outcomes.filter((outcome) => 'error' in outcome).map((outcome) => outcome.error),
  }
}

// An absent requests or responses file counts as missing: no error, an empty queue.
const missingFile: FileUnavailable = { unavailable: 'missing' }

const ciStatusFile = 'ci-status'

type ReadCi = {
  readonly ci: CiFact | null
  readonly errors: readonly ContractError[]
}

const readCi = (text: string | undefined): ReadCi => {
  if (typeof text !== 'string') return { ci: null, errors: [] }
  const result = readCiStatus(text)
  return result.accepted
    ? { ci: { origin: 'verified', ...result.status }, errors: [] }
    : { ci: null, errors: [{ file: ciStatusFile, location: null, field: null, message: result.message }] }
}

type PlanlessParts = {
  readonly errors: readonly ContractError[]
  readonly ci: CiFact | null
  readonly unattached: ReadUnattached
  readonly queue: readonly QueuedRequest[]
  readonly omittedRequests: number
  readonly requestsUnreadable: boolean
}

const planlessSnapshotOf = (files: SnapshotFiles, parts: PlanlessParts): Snapshot => {
  const observed = files.observed === undefined ? null : observedStepsOf(files.observed)
  return {
    issue: null,
    title: null,
    ...branchFieldsOf(files.worktreeBranch),
    steps: observed === null ? [] : observed.steps,
    ...(observed === null ? {} : { stepSource: 'observed' as const }),
    currentStepId: observed === null ? null : observed.currentStepId,
    currentAgent: null,
    ci: parts.ci,
    unattachedFacts: [...parts.unattached.facts, ...(observed === null ? [] : observed.unattachedFacts)],
    omittedUnattachedFacts: parts.unattached.omitted,
    queue: parts.queue,
    omittedRequests: parts.omittedRequests,
    pendingTotal: parts.queue.length + parts.omittedRequests,
    requestsUnreadable: parts.requestsUnreadable,
    errors: parts.errors,
  }
}

const verdictFieldsOf = (
  steps: readonly SnapshotStep[],
  current: PlanStep | null,
  queue: readonly QueuedRequest[],
  omitted: number,
  requestsUnreadable: boolean,
): { readonly verdict: string } => ({
  verdict: verdictOf({
    steps,
    currentStepId: current?.id ?? null,
    queue,
    omittedRequests: omitted,
    requestsUnreadable,
  }),
})

// The queue is read before the drift items join it: detected drift never pauses a role.
// shortcut: past the cap of 50 requests, an omitted blocking request pauses nothing; count omitted ones if that shows.
const roleContextOf = (
  queue: readonly QueuedRequest[],
  currentAgent: CurrentAgent | null,
  current: PlanStep | null,
  looping: ReadonlySet<string>,
): RoleContext => ({
  current: currentAgent,
  paused: new Set(queue.filter(({ blocking }) => blocking).map(({ role }) => role)),
  currentLoops: current !== null && looping.has(current.id),
})

const scenariosOf = (facts: readonly VerifiedFact[]): ScenarioCount | undefined =>
  [...facts].reverse().find((entry) => entry.scenarios !== undefined)?.scenarios

const scenariosFieldOf = (scenarios: ScenarioCount | undefined): { readonly scenarios?: ScenarioCount } =>
  scenarios === undefined ? {} : { scenarios }

type SummaryFieldsInput = {
  readonly steps: readonly SnapshotStep[]
  readonly current: PlanStep | null
  readonly queue: readonly QueuedRequest[]
  readonly omitted: number
  readonly requestsUnreadable: boolean
  readonly scenarios: ScenarioCount | undefined
}

const summaryFieldOf = (input: SummaryFieldsInput): { readonly summary: SnapshotSummary } => ({
  summary: summaryOf({
    steps: input.steps,
    currentStepId: input.current?.id ?? null,
    queue: input.queue,
    omittedRequests: input.omitted,
    requestsUnreadable: input.requestsUnreadable,
    ...(input.scenarios === undefined ? {} : { scenarios: input.scenarios }),
  }),
})

export const buildSnapshot = (
  files: SnapshotFiles,
  now: Date,
  agentStatus?: string | AgentStatusUnavailable,
): Snapshot => {
  const unavailable = isStatusUnavailable(agentStatus)
  const agentErrors = unavailable ? [agentStateError(agentStatus)] : []
  const status = unavailable ? undefined : agentStatus
  const result = readPlanFile(files.plan)
  const { ci, errors: ciErrors } = readCi(files.ciStatus)
  const unattached = readUnattached(files.unattachedEntries ?? [])
  const { queue, omittedRequests, requestsUnreadable, errors: queueErrors, pendingByStep } = readQueue(
    files.requests ?? missingFile,
    files.responses ?? missingFile,
    now,
  )
  if (!result.accepted) {
    return planlessSnapshotOf(files, {
      errors: [...result.errors, ...unattached.errors, ...queueErrors, ...ciErrors, ...agentErrors],
      ci,
      unattached,
      queue,
      omittedRequests,
      requestsUnreadable,
    })
  }
  const { plan } = result
  const { perStep, models, errors } = groupDecisions(plan.steps, files.decisions, files.offsetMinutesAt)
  const testReports = readReports(testReportFile, readTestReportFact, plan.steps, files.testReports ?? [])
  const mutationReports = readReports(mutationReportFile, readMutationReportFact, plan.steps, files.mutationReports ?? [])
  const factLines = readReports(verifiedFactEntryLabel, factLineReaderAt(now), plan.steps, files.verifiedFacts?.entries ?? [])
  const verified = [...testReports.verified, ...mutationReports.verified, ...factLines.verified]
  const ranSteps = new Set([...testReports.ranSteps, ...mutationReports.ranSteps, ...factLines.ranSteps])
  // S22: the loop counter reads the verified-facts entries only; the test-report and mutation-report
  // inputs carry no fingerprint, so they neither count toward nor reset a streak.
  const looping = loopingStepsOf(runsOf(files.verifiedFacts?.entries ?? []))
  const current = currentStepOf(plan.steps)
  // Drift items follow the requests, as an undated request does, inside the same cap of 50.
  const standard = standardTitlesOf(files.standardSteps ?? missingFile)
  const { record, errors: scopeErrors } = scopeRecordOf(files.scopeRuns ?? missingFile, files.answerRecord)
  const outOfScope = outOfScopeChangesOf(record, files.gitChanges, files.untrackedChanges)
  const outOfSpec = scenarioDriftOf(files.featureDiff)
  const baseLost = files.baseLost === true
  const drift = driftOf(plan.steps, standard.titles, files.answerRecord, [
    ...scopeTamperOf(record, files.scopeFile),
    ...wideningOf(record),
    ...(baseLost ? lostBaseOf(record) : outOfScope.candidates),
    ...outOfSpec.candidates,
  ])
  const shownDrift = drift.items.slice(0, MAX_QUEUED_REQUESTS - queue.length)
  const currentAgent = currentAgentOf(current, status)
  const pendingCounts = pendingCountsWithDrift(pendingByStep, drift.items)
  const steps = perStep.map(({ step, bucket }) =>
    toSnapshotStep(step, now, bucket, verified, ranSteps, looping, pendingCounts),
  )
  const shownQueue = withStepTitles([...queue, ...shownDrift], plan.steps)
  const omitted = omittedRequests + drift.items.length - shownDrift.length
  const scenarios = scenariosOf(factLines.verified)
  return {
    issue: plan.issue,
    title: plan.title,
    ...branchFieldsOf(files.worktreeBranch),
    ...verdictFieldsOf(steps, current, shownQueue, omitted, requestsUnreadable),
    ...summaryFieldOf({ steps, current, queue: shownQueue, omitted, requestsUnreadable, scenarios }),
    ...scenariosFieldOf(scenarios),
    steps,
    currentStepId: current?.id ?? null,
    ...stepPositionFieldOf(plan.steps, current),
    currentAgent,
    agents: agentsOf(plan.steps, roleContextOf(queue, currentAgent, current, looping), models),
    ci,
    unattachedFacts: unattached.facts,
    omittedUnattachedFacts: unattached.omitted,
    queue: shownQueue,
    omittedRequests: omitted,
    pendingTotal: shownQueue.length + omitted,
    requestsUnreadable,
    errors: [
      ...standard.errors,
      ...scopeErrors,
      ...(baseLost ? [] : outOfScope.errors),
      ...outOfSpec.errors,
      ...drift.errors,
      ...errors,
      ...testReports.errors,
      ...mutationReports.errors,
      ...(files.verifiedFacts?.errors ?? []),
      ...factLines.errors,
      ...unattached.errors,
      ...queueErrors,
      ...ciErrors,
      ...agentErrors,
    ],
  }
}
