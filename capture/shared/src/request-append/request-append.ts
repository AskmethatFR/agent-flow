import { join } from 'node:path'
import { validateRequests } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, refusalFor, requestsFile } from '../shared/confinement'

export type RequestAppenderIo = AppendIo

type Appender = (worktree: string, request: unknown) => ValidationResult

const refuse = refusalFor(requestsFile)

export function createRequestAppender(io: RequestAppenderIo): Appender {
  return function appendRequest(worktree, request) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const { directory } = confined
    const line = JSON.stringify(request)
    // The frozen schema is checked before anything is opened or written.
    const checked = validateRequests(line)
    if (!checked.accepted) return checked
    return appendLine(io, directory, join(directory, requestsFile), line, refuse)
  }
}
