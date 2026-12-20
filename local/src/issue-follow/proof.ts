import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { AgentFlowFile } from '@agent-flow/core/snapshot'
import { readAgentFlowFile, realPathOf } from '@agent-flow/daemon/snapshot'
import type { ReadIo } from '@agent-flow/daemon/snapshot'
import { createLocalWorktreeSource } from '../active-issues'
import type { LocalWorktreeSource } from '../active-issues'
import { createFollowIssue } from './index'
import type { FollowIssueReply, IssueFollowDetail } from './index'

export type ProofMode = 'launch' | 'refresh' | 'done' | 'baseline'

type CheckpointMode = Exclude<ProofMode, 'baseline'>

export type ProofVerdict = {
  readonly ok: boolean
  readonly field: string | null
  readonly reason: string | null
}

export type ProofSelection = {
  readonly title: string | null
  readonly stepIds: readonly string[]
}

export type BaselineFile = {
  readonly path: string
  readonly sha256: string
}

export type ProofBaseline = readonly BaselineFile[]

export type ProofRecords = {
  readonly plan: AgentFlowFile
  readonly decisions: AgentFlowFile
  readonly now: Date
}

export type CaptureOptions = {
  readonly mode: ProofMode
  readonly worktree: string
  readonly evidenceDir: string
  readonly now: Date
  readonly io?: ReadIo
  readonly home?: string
  readonly env?: Readonly<Record<string, string | undefined>>
}

export type ProofCommandDeps = Pick<CaptureOptions, 'io' | 'home' | 'env'>

const PLAN = 'plan.json'
const DECISIONS = 'decisions.jsonl'
const REPLY = 'reply.json'
const SELECTION = 'selection.json'
const BASELINE = 'baseline.json'
const VERDICT = 'verdict.json'
const LOCAL_PROJECT = 'local-project'
const LOCAL_WORKSPACE = 'local-worktree'
const OK: ProofVerdict = { ok: true, field: null, reason: null }

type CapturedRecords = { readonly plan: string; readonly decisions: string }

type StoredVerdict = { readonly mode: ProofMode; readonly at: string; readonly verdict: ProofVerdict }

type FollowDeps = {
  readonly io: ReadIo
  readonly now: Date
  readonly home: string
  readonly env: Readonly<Record<string, string | undefined>>
}

const failed = (field: string, reason: string): ProofVerdict => ({ ok: false, field, reason })

const isVerdict = (value: unknown): value is ProofVerdict =>
  typeof value === 'object' && value !== null && 'ok' in value

const capturedRecordsOf = (io: ReadIo, realWorktree: string): CapturedRecords | ProofVerdict => {
  const plan = readAgentFlowFile(io, realWorktree, PLAN)
  if (typeof plan !== 'string') return failed(PLAN, plan.unavailable)
  const decisions = readAgentFlowFile(io, realWorktree, DECISIONS)
  if (typeof decisions === 'string') return { plan, decisions }
  return decisions.unavailable === 'missing' ? { plan, decisions: '' } : failed(DECISIONS, decisions.unavailable)
}

const refusalAfterOf = (before: CapturedRecords, after: CapturedRecords | ProofVerdict): ProofVerdict | null => {
  if (isVerdict(after)) return failed(after.field ?? PLAN, 'changed-during-capture')
  if (before.plan !== after.plan) return failed(PLAN, 'changed-during-capture')
  if (before.decisions !== after.decisions) return failed(DECISIONS, 'changed-during-capture')
  return null
}

const admittedSourceOf = (realWorktree: string): LocalWorktreeSource => {
  const descriptor = { id: LOCAL_WORKSPACE, projectId: LOCAL_PROJECT, status: 'running', worktreeRoot: realWorktree }
  return createLocalWorktreeSource(descriptor, [descriptor])
}

const followOf = (realWorktree: string, { io, now, home, env }: FollowDeps): Promise<FollowIssueReply> => {
  const followIssue = createFollowIssue({ io, now: () => now, home, env })
  return followIssue({ workspaceId: LOCAL_WORKSPACE }, admittedSourceOf(realWorktree))
}

const followDepsOf = (options: CaptureOptions, io: ReadIo): FollowDeps => ({
  io,
  now: options.now,
  home: options.home ?? homedir(),
  env: options.env ?? process.env,
})

type ShownDetail = Pick<IssueFollowDetail, 'title' | 'steps' | 'currentStepId'>

type Compared = { readonly shown: ShownDetail; readonly expected: ShownDetail }

type Check = readonly [string, (compared: Compared) => boolean]

const shownDetailOf = (reply: FollowIssueReply): ShownDetail | null => {
  if (reply.kind !== 'issue-follow') return null
  const { title, steps, currentStepId } = reply.detail
  return { title, steps, currentStepId }
}

const expectedDetailOf = (records: ProofRecords): ShownDetail | null => {
  if (typeof records.plan !== 'string') return null
  const snapshot = buildSnapshot({ plan: records.plan, decisions: records.decisions }, records.now)
  const steps = snapshot.steps.map(({ id, title, status, timeSpent, decisions }) => ({
    id,
    title,
    status,
    timeSpent,
    decisions,
  }))
  return { title: snapshot.title, steps, currentStepId: snapshot.currentStepId }
}

const comparedOf = (reply: FollowIssueReply, records: ProofRecords): Compared | ProofVerdict => {
  const expected = expectedDetailOf(records)
  if (expected === null) return failed('title', 'plan-record-missing')
  const shown = shownDetailOf(reply)
  if (shown === null) return failed('reply', 'refused')
  return { shown, expected }
}

const stepShapesOf = (detail: ShownDetail) =>
  detail.steps.map(({ id, title, status }) => ({ id, title, status }))

const stepIdsOf = (detail: ShownDetail): readonly string[] => detail.steps.map(({ id }) => id)

const selectionOf = (reply: FollowIssueReply): ProofSelection | null => {
  const shown = shownDetailOf(reply)
  return shown === null ? null : { title: shown.title, stepIds: stepIdsOf(shown) }
}

const timeSpentOf = (detail: ShownDetail) => detail.steps.map(({ timeSpent }) => timeSpent)

const decisionsOf = (detail: ShownDetail) => detail.steps.map(({ decisions }) => decisions)

const LAUNCH_CHECKS: readonly Check[] = [
  ['title', ({ shown, expected }) => typeof shown.title === 'string' && shown.title === expected.title],
  [
    'steps',
    ({ shown, expected }) =>
      shown.steps.length > 0 && isDeepStrictEqual(stepShapesOf(shown), stepShapesOf(expected)),
  ],
  [
    'currentStep',
    ({ shown, expected }) =>
      typeof shown.currentStepId === 'string' && shown.currentStepId === expected.currentStepId,
  ],
  ['timeSpent', ({ shown, expected }) => isDeepStrictEqual(timeSpentOf(shown), timeSpentOf(expected))],
]

const REFRESH_CHECKS: readonly Check[] = [
  ...LAUNCH_CHECKS,
  ['decisions', ({ shown, expected }) => isDeepStrictEqual(decisionsOf(shown), decisionsOf(expected))],
]

const verdictFrom = (compared: Compared, checks: readonly Check[]): ProofVerdict => {
  const unsatisfied = checks.find(([, holds]) => !holds(compared))
  return unsatisfied === undefined ? OK : failed(unsatisfied[0], 'mismatch')
}

export const launchVerdictOf = (reply: FollowIssueReply, records: ProofRecords): ProofVerdict => {
  const compared = comparedOf(reply, records)
  return isVerdict(compared) ? compared : verdictFrom(compared, LAUNCH_CHECKS)
}

export const refreshVerdictOf = (reply: FollowIssueReply, records: ProofRecords): ProofVerdict => {
  const compared = comparedOf(reply, records)
  if (isVerdict(compared)) return compared
  if (typeof records.decisions !== 'string') return failed('decisions', 'decisions-record-missing')
  return verdictFrom(compared, REFRESH_CHECKS)
}

const DONE_STEP_CHECKS: readonly Check[] = [
  [
    'steps',
    ({ shown, expected }) =>
      isDeepStrictEqual(stepShapesOf(shown), stepShapesOf(expected)) &&
      shown.currentStepId === expected.currentStepId &&
      shown.steps.every(({ status }) => status === 'done'),
  ],
  [
    'timeSpent',
    ({ shown, expected }) =>
      shown.steps.every(({ timeSpent }) => timeSpent !== null) &&
      isDeepStrictEqual(timeSpentOf(shown), timeSpentOf(expected)),
  ],
  ['decisions', ({ shown, expected }) => isDeepStrictEqual(decisionsOf(shown), decisionsOf(expected))],
]

export const doneVerdictOf = (
  reply: FollowIssueReply,
  records: ProofRecords,
  selection: ProofSelection,
): ProofVerdict => {
  const compared = comparedOf(reply, records)
  if (isVerdict(compared)) return compared
  if (typeof records.decisions !== 'string') return failed('decisions', 'decisions-record-missing')
  const selectionCheck: Check = [
    'selection',
    ({ shown }) =>
      shown.title === selection.title && isDeepStrictEqual(stepIdsOf(shown), selection.stepIds),
  ]
  return verdictFrom(compared, [selectionCheck, ...DONE_STEP_CHECKS])
}

const verdictOf = (
  mode: CheckpointMode,
  reply: FollowIssueReply,
  records: ProofRecords,
  selection: ProofSelection | null,
): ProofVerdict => {
  if (mode === 'launch') return launchVerdictOf(reply, records)
  if (mode === 'refresh') return refreshVerdictOf(reply, records)
  return selection === null ? failed(SELECTION, 'unreadable') : doneVerdictOf(reply, records, selection)
}

const writeEvidenceOf = (
  options: CaptureOptions,
  mode: CheckpointMode,
  records: CapturedRecords,
  reply: FollowIssueReply,
  selection: ProofSelection | null,
): ProofVerdict => {
  const evidenceRecords: ProofRecords = { plan: records.plan, decisions: records.decisions, now: options.now }
  const verdict = verdictOf(mode, reply, evidenceRecords, selection)
  mkdirSync(options.evidenceDir, { recursive: true })
  writeFileSync(join(options.evidenceDir, PLAN), records.plan)
  writeFileSync(join(options.evidenceDir, DECISIONS), records.decisions)
  writeFileSync(join(options.evidenceDir, REPLY), JSON.stringify(reply))
  if (mode === 'launch') {
    writeFileSync(join(options.evidenceDir, SELECTION), JSON.stringify(selectionOf(reply)))
  }
  writeFileSync(
    join(options.evidenceDir, VERDICT),
    JSON.stringify({ mode, at: options.now.toISOString(), verdict }),
  )
  return verdict
}

const baselineCaptureVerdictOf = (recorded: ProofBaseline): ProofVerdict =>
  recorded.length === 0 ? failed(CORE_DIR, 'missing') : OK

const baselineCheckpointOf = (options: CaptureOptions): ProofVerdict => {
  const recorded = baselineOf(options.worktree)
  const verdict = baselineCaptureVerdictOf(recorded)
  mkdirSync(options.evidenceDir, { recursive: true })
  writeFileSync(join(options.evidenceDir, BASELINE), JSON.stringify(recorded))
  writeFileSync(
    join(options.evidenceDir, VERDICT),
    JSON.stringify({ mode: options.mode, at: options.now.toISOString(), verdict }),
  )
  return verdict
}

const selectionForModeOf = (
  options: CaptureOptions,
  mode: CheckpointMode,
): ProofSelection | ProofVerdict | null => {
  if (mode !== 'done') return null
  const selection = selectionInEvidenceOf(options.evidenceDir)
  return selection === null ? failed(SELECTION, 'unreadable') : selection
}

export const captureCheckpoint = async (options: CaptureOptions): Promise<ProofVerdict> => {
  if (options.mode === 'baseline') return baselineCheckpointOf(options)
  const mode = options.mode
  const io = options.io ?? fs
  const realWorktree = realPathOf(io, options.worktree)
  if (realWorktree === null) return failed('worktree', 'unreadable')
  const before = capturedRecordsOf(io, realWorktree)
  if (isVerdict(before)) return before
  const selection = selectionForModeOf(options, mode)
  if (isVerdict(selection)) return selection
  const reply = await followOf(realWorktree, followDepsOf(options, io))
  const after = capturedRecordsOf(io, realWorktree)
  const refusal = refusalAfterOf(before, after)
  return refusal ?? writeEvidenceOf(options, mode, before, reply, selection)
}

const parsedJsonOf = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch {
    return null
  }
}

const textInOf = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

const storedVerdictOf = (evidenceDir: string): StoredVerdict | null =>
  parsedJsonOf(join(evidenceDir, VERDICT)) as StoredVerdict | null

const selectionInEvidenceOf = (evidenceDir: string): ProofSelection | null =>
  parsedJsonOf(join(evidenceDir, SELECTION)) as ProofSelection | null

const recordsInEvidenceOf = (evidenceDir: string, now: Date): ProofRecords | null => {
  const plan = textInOf(join(evidenceDir, PLAN))
  const decisions = textInOf(join(evidenceDir, DECISIONS))
  return plan === null || decisions === null ? null : { plan, decisions, now }
}

const verifyBaselineOf = (evidenceDir: string, stored: StoredVerdict): ProofVerdict => {
  const recorded = parsedJsonOf(join(evidenceDir, BASELINE)) as ProofBaseline | null
  if (recorded === null) return failed(BASELINE, 'unreadable')
  const rerun = baselineCaptureVerdictOf(recorded)
  return isDeepStrictEqual(rerun, stored.verdict) ? rerun : failed(VERDICT, 'mismatch')
}

export const verifyCheckpoint = (evidenceDir: string): ProofVerdict => {
  const stored = storedVerdictOf(evidenceDir)
  if (stored === null || typeof stored.at !== 'string') return failed(VERDICT, 'unreadable')
  if (stored.mode === 'baseline') return verifyBaselineOf(evidenceDir, stored)
  const reply = parsedJsonOf(join(evidenceDir, REPLY)) as FollowIssueReply | null
  if (reply === null) return failed(REPLY, 'unreadable')
  const records = recordsInEvidenceOf(evidenceDir, new Date(stored.at))
  if (records === null) return failed(PLAN, 'unreadable')
  const rerun = verdictOf(stored.mode, reply, records, selectionInEvidenceOf(evidenceDir))
  return isDeepStrictEqual(rerun, stored.verdict) ? rerun : failed(VERDICT, 'mismatch')
}

const CORE_DIR = 'core'

const filesUnder = (root: string, relative: string): string[] => {
  const directory = join(root, relative)
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${relative}/${entry.name}`
    return entry.isDirectory() ? filesUnder(root, path) : [path]
  })
}

export const baselineOf = (repoRoot: string): ProofBaseline =>
  filesUnder(repoRoot, CORE_DIR)
    .sort()
    .map((path) => ({
      path,
      sha256: createHash('sha256').update(readFileSync(join(repoRoot, path))).digest('hex'),
    }))

export const baselineVerdictOf = (recorded: ProofBaseline, current: ProofBaseline): ProofVerdict => {
  const currentPaths = new Set(current.map(({ path }) => path))
  const recordedPaths = new Set(recorded.map(({ path }) => path))
  for (const entry of recorded) {
    if (!currentPaths.has(entry.path)) return failed(entry.path, 'removed')
    const now = current.find(({ path }) => path === entry.path)
    if (now?.sha256 !== entry.sha256) return failed(entry.path, 'changed')
  }
  const added = current.find(({ path }) => !recordedPaths.has(path))
  return added === undefined ? OK : failed(added.path, 'added')
}

const USAGE = 'usage: standalone-real-issue-proof <launch|refresh|done|baseline> <root> <evidenceDir> [now]\n'

const instantOrNowOf = (text: string | undefined): Date | null => {
  if (text === undefined) return new Date()
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const isProofMode = (mode: string | undefined): mode is ProofMode =>
  mode === 'launch' || mode === 'refresh' || mode === 'done' || mode === 'baseline'

const commandOptionsOf = (args: readonly string[], deps: ProofCommandDeps): CaptureOptions | null => {
  const [mode, worktree, evidenceDir, instant] = args
  if (args.length < 3 || args.length > 4) return null
  if (!isProofMode(mode)) return null
  if (worktree === undefined || evidenceDir === undefined) return null
  const now = instantOrNowOf(instant)
  return now === null ? null : { mode, worktree, evidenceDir, now, ...deps }
}

export const runProofCommand = async (
  args: readonly string[],
  writeOut: (text: string) => void,
  writeError: (text: string) => void,
  deps: ProofCommandDeps = {},
): Promise<number> => {
  const options = commandOptionsOf(args, deps)
  if (options === null) {
    writeError(USAGE)
    return 2
  }
  const verdict = await captureCheckpoint(options)
  writeOut(`${JSON.stringify(verdict)}\n`)
  return verdict.ok ? 0 : 1
}
