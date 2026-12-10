import { closeSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { createPlan, planNamesIssue } from '@agent-flow/core/lifecycle'
import { alreadyExists, createAtomically } from '../shared/atomic-write'
import type { CreateIo } from '../shared/atomic-write'
import { hostStateFolder } from '../shared/host-state'
import {
  attempt,
  codeOf,
  confirmAgentFlowDirectory,
  inspectAgentFlowDirectory,
  locateAgentFlow,
  readContractFile,
  readPlan,
  refusalFor,
} from '../shared/confinement'
import type { ReadIo } from '../shared/confinement'

export type PlanSeederIo = CreateIo & ReadIo

type Seeder = (worktree: string, issue: string, title: string) => ValidationResult

const refuse = refusalFor('plan.json')

export const isExistingPlanRefusal = (result: ValidationResult): boolean =>
  !result.accepted && result.errors.map((error) => error.message).includes(alreadyExists)

const namesIssue = (io: ReadIo, planPath: string, issue: string): boolean => {
  const existing = readPlan(io, planPath)
  return 'text' in existing && planNamesIssue(existing.text, issue)
}

const refuseBinding = refusalFor('issue-binding')

// Q5 (docs/technical/design/drift-detection.md section 8): the operator's seed binds the worktree to its issue
// in host state, outside the worktree, once: the binding never moves; a seed of the same issue is accepted and a
// seed of another issue refused. agent-flow-scope takes the issue number from this file only.
export function bindIssue(home: string, worktree: string, issue: string): ValidationResult {
  const located = locateAgentFlow(worktree, refuseBinding)
  if (!('directory' in located)) return located
  const folder = hostStateFolder(home, located.realWorktree, refuseBinding)
  if (typeof folder !== 'string') return folder
  const path = join(folder, 'issue-binding')
  try {
    writeFileSync(path, issue, { flag: 'wx', mode: 0o600 })
    return { accepted: true }
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') return refuseBinding('cannot be written')
  }
  // A seed of another issue is refused, so the plan can never name an issue the scope is not read from.
  const bound = readContractFile({ openSync, readSync, closeSync }, path, refuseBinding)
  if ('accepted' in bound) return bound
  return bound.text === issue ? { accepted: true } : refuseBinding('bound to another issue')
}

export function createPlanSeeder(io: PlanSeederIo): Seeder {
  return function seedPlan(worktree, issue, title) {
    const plan = createPlan(issue, title)
    if (!plan.accepted) return plan
    const located = locateAgentFlow(worktree, refuse)
    if (!('directory' in located)) return located
    const { directory } = located
    attempt(() => mkdirSync(directory))
    const directoryRefusal = inspectAgentFlowDirectory(directory, refuse)
    if (directoryRefusal !== undefined) return directoryRefusal
    const planPath = join(directory, 'plan.json')
    const created = createAtomically(io, directory, planPath, plan.plan, 0o666)
    if (!isExistingPlanRefusal(created)) return created
    const unconfirmed = confirmAgentFlowDirectory(directory, refuse)
    if (unconfirmed !== undefined) return unconfirmed
    return namesIssue(io, planPath, issue) ? { accepted: true } : created
  }
}
