import { join } from 'node:path'
import { isRequestIdTaken, validateRequests } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, refusalFor, requestsFile } from '../shared/confinement'
import { withStepInProgress } from '../shared/step-in-progress'

export type RequestAppenderIo = AppendIo

type Appender = (worktree: string, request: unknown) => ValidationResult

const refuse = refusalFor(requestsFile)

export function createRequestAppender(io: RequestAppenderIo): Appender {
  return function appendRequest(worktree, request) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const { directory } = confined
    const completed = withStepInProgress(io, directory, request, requestsFile, refuse)
    if (!('record' in completed)) return completed
    const line = JSON.stringify(completed.record)
    // The frozen schema is checked before anything is opened or written.
    const checked = validateRequests(line)
    if (!checked.accepted) return checked
    // The checked line is a request, so it has a string id.
    const { id } = completed.record as { id: string }
    return appendLine(io, directory, join(directory, requestsFile), line, refuse, (existing) =>
      isRequestIdTaken(existing, id) ? refuse('must be unique', 'id') : { accepted: true },
    )
  }
}
