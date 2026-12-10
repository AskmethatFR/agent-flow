import { realpathSync } from 'node:fs'
import { type PlatformPath, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { checkContractFile } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { digestOf, failuresOf } from '@agent-flow/core/drift'
import type { Failure } from '@agent-flow/core/drift'
import { ROLE_IDS, factStepOf } from '@agent-flow/core/lifecycle'
import { readMutationReport, readTestReport } from '@agent-flow/core/snapshot'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, inspectFolder, readContractFile, readPlan, refusalFor } from '../shared/confinement'
import type { ContractFile, Refuse, Rejected } from '../shared/confinement'
import { hostStateFolder } from '../shared/host-state'

type Tool = 'vitest' | 'cucumber-js' | 'stryker'

// The run is [at - durationMs, at]: at is its end, durationMs its length (a safe non-negative integer).
// statedRole is the id the agent wrote on its command: untrusted, so only a ROLE_IDS member is kept.
// tool is the tool whose command grammar the command matched, never a name taken from the event.
export type ObservedRun = {
  readonly agentType: unknown
  readonly statedRole?: unknown
  readonly tool: Tool
  readonly at: string
  readonly durationMs: number
}

// home is the folder under which the capture host keeps its state (os.homedir() in the hook).
type Appender = (worktree: string, run: ObservedRun, home: string) => ValidationResult

const factsFile = 'verified-facts.jsonl'
const refuse = refusalFor(factsFile)
const hostPrefix = 'agentic-team:'

// Ruling G2 (docs/technical/decisions/verified-facts.md S13): a bare role id, or one with the
// agentic-team: prefix, is host-observed; any other prefix is not. A run with no host role is
// still asked of factStepOf with null, never '' (a role-less step has the role '', S12 (a)).
export const hostRoleOf = (agentType: unknown): string | undefined => {
  if (typeof agentType !== 'string') return undefined
  const name = agentType.startsWith(hostPrefix) ? agentType.slice(hostPrefix.length) : agentType
  return ROLE_IDS.find((role) => role === name)
}

type Counts =
  | { readonly passed: number; readonly total: number; readonly failedSuites: number; readonly failures?: readonly Failure[] }
  | { readonly detected: number; readonly surviving: number }

type Parsed = { readonly accepted: true; readonly counts: Counts } | { readonly accepted: false; readonly message: string }

// Security F1 on #235 (CWE-200): vitest names a suite by its absolute path, which holds the user's
// home. The id keeps the path relative to the worktree, resolved from it as a relative name is; a
// file outside the worktree, on another drive, or the worktree itself gives no id and its failure is dropped.
// paths is the host's path module; a test passes win32 to drive the Windows rules on any host.
type PathRules = Pick<PlatformPath, 'isAbsolute' | 'relative' | 'resolve' | 'sep'>

export const relativeFileOf =
  (realWorktree: string, paths: PathRules = { isAbsolute, relative, resolve, sep }) =>
  (file: string): string | undefined => {
    const path = paths.relative(realWorktree, paths.resolve(realWorktree, file))
    const segments = path.split(paths.sep)
    // Security F3 on #235: across Windows drives relative() returns the absolute path itself.
    if (path === '' || segments[0] === '..' || paths.isAbsolute(path)) return undefined
    // Dev-lead F1: '/' on every host, as vitest names a file and the loop ids are written.
    return segments.join('/')
  }

const testCountsOf =
  (tool: 'vitest' | 'cucumber-js') =>
  (text: string, realWorktree: string, home: string): Parsed => {
    const parsed = readTestReport(text)
    if (!parsed.accepted) return parsed
    const { source, passed, total, failedSuites } = parsed.report
    if (source !== tool) return { accepted: false, message: `is not a ${tool} JSON report` }
    // Security F2 on #235 (CWE-200): a test named from __filename holds a machine path in its name.
    // A degenerate home ('' or '/') matches every name and drops every failure: safe, and hostStateFolder refuses it after.
    const named = parsed.failedTests.filter(({ name }) => !name.includes(realWorktree) && !name.includes(home))
    // verified-fact:2: a fingerprint is core's digest, the first 128 bits of the message's SHA-256 in hex.
    const failures = failuresOf(named, digestOf, relativeFileOf(realWorktree))
    return { accepted: true, counts: { passed, total, failedSuites, ...failures } }
  }

const mutationCountsOf = (text: string): Parsed => {
  const parsed = readMutationReport(text)
  if (!parsed.accepted) return parsed
  const { detected, surviving } = parsed.report
  return { accepted: true, counts: { detected, surviving } }
}

// Each tool writes its JSON report at one fixed path (docs verified-facts.md S12 (f)), read by core's
// own reader, which refuses an over-bound report whole before JSON.parse.
type Report = { readonly folder: string; readonly path: string; readonly countsOf: (text: string, realWorktree: string, home: string) => Parsed }

const reports: Record<Tool, Report> = {
  vitest: { folder: 'reports/vitest', path: 'reports/vitest/vitest.json', countsOf: testCountsOf('vitest') },
  'cucumber-js': { folder: 'reports/cucumber', path: 'reports/cucumber/cucumber.json', countsOf: testCountsOf('cucumber-js') },
  stryker: { folder: 'reports/mutation', path: 'reports/mutation/mutation.json', countsOf: mutationCountsOf },
}

// Docs verified-facts.md S12: the report is fresh only when both its modification time and its
// change time fall in the observed run. mtime alone proves nothing (touch -d sets it to any
// instant); the ctime stays at the real time of the change. The ends are whole milliseconds, as
// `at` is, so a time is compared by its millisecond.
const writtenDuring = (run: ObservedRun, file: ContractFile): boolean => {
  const end = Date.parse(run.at)
  return [file.mtimeMs, file.ctimeMs].every((time) => time >= end - run.durationMs && Math.floor(time) <= end)
}

// Docs verified-facts.md S12 (Security F5): each folder of the fixed path is lstat'ed as a directory,
// not a link, before the read, since O_NOFOLLOW covers the last component only. Same chain as
// docs/technical/decisions/plan-writer-confinement.md:86.
const inspectReportFolders = (io: AppendIo, realWorktree: string, report: Report, refuseReport: Refuse): Rejected | undefined => {
  for (const folder of ['reports', report.folder]) {
    const refusal = inspectFolder(io.lstatSync, join(realWorktree, folder), folder, refuseReport)
    if (refusal !== undefined) return refusal
  }
  return undefined
}

// A folder swapped for a link after its lstat is caught here, once the report is open: the folder
// chain must still resolve to itself, as confined-append checks .agent-flow after its open. A swap
// undone before this check is not seen here: confirmReportFile catches it.
const confirmReportFolder = (realWorktree: string, report: Report, refuseReport: Refuse): Rejected | undefined => {
  const folder = join(realWorktree, report.folder)
  try {
    if (realpathSync(folder) !== folder) return refuseReport(`${report.folder} must be a real directory`)
  } catch {
    return refuseReport(`${report.folder} cannot be read`)
  }
  return undefined
}

// A swap undone before confirmReportFolder leaves the path on another file than the one read
// (Security F4 on #128): the path must still name the read file, by dev and inode.
const confirmReportFile = (io: AppendIo, path: string, read: ContractFile, refuseReport: Refuse): Rejected | undefined => {
  try {
    const linked = io.lstatSync(path)
    if (linked.dev === read.dev && linked.ino === read.ino) return undefined
  } catch {}
  return refuseReport('was replaced once read')
}

// Read from the tool's fixed path under the worktree, never from a path in the command, and parsed
// by core's own reader, so the host holds no parsing rule.
const countsOf = (io: AppendIo, realWorktree: string, run: ObservedRun, home: string): Counts | Rejected => {
  const report = reports[run.tool]
  const refuseReport = refusalFor(report.path)
  const unsafe = inspectReportFolders(io, realWorktree, report, refuseReport)
  if (unsafe !== undefined) return unsafe
  const path = join(realWorktree, report.path)
  const read = readContractFile(io, path, refuseReport)
  if ('accepted' in read) return read
  const swapped = confirmReportFolder(realWorktree, report, refuseReport) ?? confirmReportFile(io, path, read, refuseReport)
  if (swapped !== undefined) return swapped
  if (!writtenDuring(run, read)) return refuseReport('was not written during the run')
  const parsed = report.countsOf(read.text, realWorktree, home)
  return parsed.accepted ? parsed.counts : refuseReport(parsed.message)
}

export function createFactAppender(io: AppendIo): Appender {
  return function appendFact(worktree, run, home) {
    const hostRole = hostRoleOf(run.agentType)
    const agentRole = ROLE_IDS.find((id) => id === run.statedRole)
    const role = hostRole ?? agentRole ?? null
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const plan = readPlan(io, join(confined.directory, 'plan.json'))
    if ('accepted' in plan) return plan
    const step = factStepOf(plan.text, role)
    if (!step.accepted) return step
    const counts = countsOf(io, confined.realWorktree, run, home)
    if ('accepted' in counts) return counts
    const line = JSON.stringify({
      at: run.at,
      tool: run.tool,
      step: step.stepId,
      attachment: step.attachment,
      role,
      roleFrom: hostRole !== undefined ? 'host' : agentRole !== undefined ? 'agent' : null,
      ...counts,
    })
    const checked = checkContractFile(factsFile, line)
    if (!checked.accepted) return checked
    const written = appendLine(io, confined.directory, join(confined.directory, factsFile), line, refuse)
    if (!written.accepted) return written
    // Docs verified-facts.md S17: the record copy follows an accepted worktree append and only that, so
    // a line the worktree refused never leaves a copy that could confirm a hand-copied line. A refused
    // record append leaves the worktree line in place.
    const folder = hostStateFolder(home, confined.realWorktree, refuse)
    if (typeof folder !== 'string') return folder
    return appendLine(io, folder, join(folder, factsFile), line, refuse)
  }
}
