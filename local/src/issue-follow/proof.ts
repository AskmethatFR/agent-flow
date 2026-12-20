import * as fs from 'node:fs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

export type ProofMode = 'launch' | 'refresh'

export type ProofVerdict = {
  readonly ok: boolean
  readonly field: string | null
  readonly reason: string | null
}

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

const isVerdict = (value: object): value is ProofVerdict => 'ok' in value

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

const writeEvidenceOf = (options: CaptureOptions, records: CapturedRecords, reply: FollowIssueReply): ProofVerdict => {
  const evidenceRecords: ProofRecords = { plan: records.plan, decisions: records.decisions, now: options.now }
  const verdict = options.mode === 'launch' ? launchVerdictOf(reply, evidenceRecords) : refreshVerdictOf(reply, evidenceRecords)
  mkdirSync(options.evidenceDir, { recursive: true })
  writeFileSync(join(options.evidenceDir, PLAN), records.plan)
  writeFileSync(join(options.evidenceDir, DECISIONS), records.decisions)
  writeFileSync(join(options.evidenceDir, REPLY), JSON.stringify(reply))
  writeFileSync(
    join(options.evidenceDir, VERDICT),
    JSON.stringify({ mode: options.mode, at: options.now.toISOString(), verdict }),
  )
  return verdict
}

export const captureCheckpoint = async (options: CaptureOptions): Promise<ProofVerdict> => {
  const io = options.io ?? fs
  const realWorktree = realPathOf(io, options.worktree)
  if (realWorktree === null) return failed('worktree', 'unreadable')
  const before = capturedRecordsOf(io, realWorktree)
  if (isVerdict(before)) return before
  const reply = await followOf(realWorktree, followDepsOf(options, io))
  const after = capturedRecordsOf(io, realWorktree)
  const refusal = refusalAfterOf(before, after)
  return refusal ?? writeEvidenceOf(options, before, reply)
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

const recordsInEvidenceOf = (evidenceDir: string, now: Date): ProofRecords | null => {
  const plan = textInOf(join(evidenceDir, PLAN))
  const decisions = textInOf(join(evidenceDir, DECISIONS))
  return plan === null || decisions === null ? null : { plan, decisions, now }
}

export const verifyCheckpoint = (evidenceDir: string): ProofVerdict => {
  const stored = storedVerdictOf(evidenceDir)
  if (stored === null || typeof stored.at !== 'string') return failed(VERDICT, 'unreadable')
  const reply = parsedJsonOf(join(evidenceDir, REPLY)) as FollowIssueReply | null
  if (reply === null) return failed(REPLY, 'unreadable')
  const records = recordsInEvidenceOf(evidenceDir, new Date(stored.at))
  if (records === null) return failed(PLAN, 'unreadable')
  const rerun = stored.mode === 'launch' ? launchVerdictOf(reply, records) : refreshVerdictOf(reply, records)
  return isDeepStrictEqual(rerun, stored.verdict) ? rerun : failed(VERDICT, 'mismatch')
}

const USAGE = 'usage: standalone-real-issue-proof <launch|refresh> <worktree> <evidenceDir> [now]\n'

const instantOrNowOf = (text: string | undefined): Date | null => {
  if (text === undefined) return new Date()
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const commandOptionsOf = (args: readonly string[], deps: ProofCommandDeps): CaptureOptions | null => {
  const [mode, worktree, evidenceDir, instant] = args
  if (args.length < 3 || args.length > 4) return null
  if (mode !== 'launch' && mode !== 'refresh') return null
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
