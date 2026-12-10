import { join } from 'node:path'
import { validateScope } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { touchesOf } from '@agent-flow/core/drift'
import { replaceAtomically } from '../shared/atomic-write'
import type { ReplaceIo } from '../shared/atomic-write'
import { confineAgentFlow, readContractFile, refusalFor } from '../shared/confinement'
import type { ReadIo, Rejected } from '../shared/confinement'
import { hostStateFolder, issueBindingFile } from '../shared/host-state'

// readIssue runs gh with fixed arguments in the worktree and returns what it printed.
export type ScopeWriterIo = ReplaceIo & ReadIo & { readonly readIssue: (issue: string, cwd: string) => string }

const refuse = refusalFor('scope.json')
const refuseBinding = refusalFor(issueBindingFile)
const refuseIssue = refusalFor('issue')
const unreadIssue = refuseIssue('cannot be read')

// The issue number comes from the binding agent-flow-plan wrote in host state, never from an argument
// (docs/technical/design/drift-detection.md section 6, row "issue body"); it is the only variable gh argument.
const boundIssue = (io: ReadIo, folder: string): string | Rejected => {
  const binding = readContractFile(io, join(folder, issueBindingFile), refuseBinding)
  if ('accepted' in binding) return binding
  // One limit for the issue number: the scope contract's own `issue` pattern (scope.schema.json), checked before gh runs.
  const asScope = `{"issue":${JSON.stringify(`#${binding.text}`)},"paths":[]}`
  return validateScope(asScope).accepted ? binding.text : refuseBinding('is not an issue number')
}

// gh's failure text and its output never reach the refusal: only "cannot be read".
const bodyOf = (io: ScopeWriterIo, issue: string, cwd: string): string | Rejected => {
  try {
    const { body } = JSON.parse(io.readIssue(issue, cwd)) as { body: unknown }
    return typeof body === 'string' ? body : unreadIssue
  } catch {
    return unreadIssue
  }
}

// The confined writer of scope.json (docs/technical/decisions/scope-origin.md): it reads the bound issue's
// "## Touches" itself, validates the entries against the scope contract and replaces scope.json atomically.
export function createScopeWriter(io: ScopeWriterIo): (home: string, worktree: string) => ValidationResult {
  return function writeScope(home, worktree) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const folder = hostStateFolder(home, confined.realWorktree, refuse)
    if (typeof folder !== 'string') return folder
    const issue = boundIssue(io, folder)
    if (typeof issue !== 'string') return issue
    const body = bodyOf(io, issue, confined.realWorktree)
    if (typeof body !== 'string') return body
    const touches = touchesOf(body)
    if ('refused' in touches) return refuseIssue(touches.refused)
    const text = `${JSON.stringify({ issue: `#${issue}`, paths: touches.paths }, null, 2)}\n`
    const valid = validateScope(text)
    if (!valid.accepted) return valid
    return replaceAtomically(io, confined.directory, join(confined.directory, 'scope.json'), text, 0o666)
  }
}
