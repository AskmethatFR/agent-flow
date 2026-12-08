import { join } from 'node:path'
import { serializeDecision } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, decisionsFile, refusalFor } from '../shared/confinement'
import { withStepInProgress } from '../shared/step-in-progress'

export type DecisionAppenderIo = AppendIo

type Appender = (worktree: string, decision: unknown) => ValidationResult

const refuse = refusalFor(decisionsFile)

export function createDecisionAppender(io: DecisionAppenderIo): Appender {
  return function appendDecision(worktree, decision) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const { directory } = confined
    const completed = withStepInProgress(io, directory, decision, decisionsFile, refuse)
    if (!('record' in completed)) return completed
    const serialized = serializeDecision(completed.record)
    if (!serialized.accepted) return { accepted: false, errors: [serialized.error] }
    return appendLine(io, directory, join(directory, decisionsFile), serialized.line, refuse)
  }
}
