import { join } from 'node:path'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, refusalFor } from '../shared/confinement'

export type RequestAppenderIo = AppendIo

export const requestsFile = 'requests.jsonl'

type Appender = (worktree: string, request: unknown) => ValidationResult

const refuse = refusalFor(requestsFile)

export function createRequestAppender(io: RequestAppenderIo): Appender {
  return function appendRequest(worktree, request) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const { directory } = confined
    return appendLine(io, directory, join(directory, requestsFile), JSON.stringify(request), refuse)
  }
}
