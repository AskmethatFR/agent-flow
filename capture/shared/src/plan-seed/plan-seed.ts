import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { createPlan, planNamesIssue } from '@agent-flow/core/lifecycle'
import { alreadyExists, createAtomically } from '../shared/atomic-write'
import type { CreateIo } from '../shared/atomic-write'
import { existingHostStateFolder, hostStateFolder, issueBindingFile } from '../shared/host-state'
import {
  attempt,
  confirmAgentFlowDirectory,
  inspectAgentFlowDirectory,
  isMissing,
  locateAgentFlow,
  readContractFile,
  readPlan,
  refusalFor,
} from '../shared/confinement'
import type { ReadIo } from '../shared/confinement'

export type PlanSeederIo = CreateIo & ReadIo

type Seeder = (worktree: string, issue: string, title: string) => ValidationResult

const refuse = refusalFor('plan.json')

const namesIssue = (io: ReadIo, planPath: string, issue: string): boolean => {
  const existing = readPlan(io, planPath)
  return 'text' in existing && planNamesIssue(existing.text, issue)
}

const refuseBinding = refusalFor(issueBindingFile)

const boundToAnotherIssue = 'bound to another issue'

// Every refusal here carries one error: createAtomically's own "already exists" refusal.
const isAlreadyExists = (result: ValidationResult): boolean =>
  !result.accepted && result.errors[0].message === alreadyExists

// The plan of another issue or the binding to another issue: the slot is taken (exit 3 of agent-flow-plan).
export const isTakenSlotRefusal = (result: ValidationResult): boolean =>
  !result.accepted && [alreadyExists, boundToAnotherIssue].includes(result.errors[0].message)

// A seed of another issue is refused, so the plan never names an issue the scope is not read from, with one
// residual race, accepted: two seeds of different issues at once, plan.json removed between them, leave the plan
// of the later seed beside the binding of the earlier one (the later seed still exits 3).
const sameIssue = (io: ReadIo, path: string, issue: string): ValidationResult => {
  const bound = readContractFile(io, path, refuseBinding)
  if ('accepted' in bound) return bound
  return bound.text === issue ? { accepted: true } : refuseBinding(boundToAnotherIssue)
}

type Binder = (home: string, worktree: string, issue: string) => ValidationResult

// Q5 (docs/technical/design/drift-detection.md section 8): the operator's seed binds the worktree to its issue
// in host state, outside the worktree, once: the binding never moves; a seed of the same issue is accepted and a
// seed of another issue refused. agent-flow-scope takes the issue number from this file only. checkBinding reads
// the binding before the seed and creates nothing; bindIssue writes it after, so a refused binding seeds no plan.
export function createIssueBinder(io: PlanSeederIo): { checkBinding: Binder; bindIssue: Binder } {
  return {
    checkBinding(home, worktree, issue) {
      const located = locateAgentFlow(worktree, refuseBinding)
      if (!('directory' in located)) return located
      const folder = existingHostStateFolder(home, located.realWorktree, refuseBinding)
      if (folder === undefined) return { accepted: true }
      if (typeof folder !== 'string') return folder
      const bound = sameIssue(io, join(folder, issueBindingFile), issue)
      return !bound.accepted && isMissing(bound) ? { accepted: true } : bound
    },
    bindIssue(home, worktree, issue) {
      const located = locateAgentFlow(worktree, refuseBinding)
      if (!('directory' in located)) return located
      const folder = hostStateFolder(home, located.realWorktree, refuseBinding)
      if (typeof folder !== 'string') return folder
      const path = join(folder, issueBindingFile)
      const created = createAtomically(io, folder, path, issue, 0o600)
      // Another seed may have bound the worktree since checkBinding read it.
      return isAlreadyExists(created) ? sameIssue(io, path, issue) : created
    },
  }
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
    if (!isAlreadyExists(created)) return created
    const unconfirmed = confirmAgentFlowDirectory(directory, refuse)
    if (unconfirmed !== undefined) return unconfirmed
    return namesIssue(io, planPath, issue) ? { accepted: true } : created
  }
}
