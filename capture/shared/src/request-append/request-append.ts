import { join } from 'node:path'
import { isBlockingRequest, isRequestIdTaken, validateRequests } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, refusalFor, requestsFile } from '../shared/confinement'
import { defaultLockPolicy, withLock } from '../shared/plan-lock'
import type { LockPolicy } from '../shared/plan-lock'
import { withStepInProgress } from '../shared/step-in-progress'

export type RequestAppenderIo = AppendIo

type Appender = (worktree: string, request: unknown) => ValidationResult

const refuse = refusalFor(requestsFile)

const lockFileName = '.requests.lock'

export function createRequestAppender(io: RequestAppenderIo, policy: LockPolicy = defaultLockPolicy): Appender {
  return function appendRequest(worktree, request) {
    const confined = confineAgentFlow(worktree, refuse)
    if ('accepted' in confined) return confined
    const { directory } = confined
    const completed = withStepInProgress(io, directory, request, requestsFile, refuse, true)
    if (!('record' in completed)) return completed
    const line = JSON.stringify(completed.record)
    // The frozen schema is checked before anything is opened or written.
    const checked = validateRequests(line)
    if (!checked.accepted) return checked
    // The checked line is a request, so it has a string id.
    const { id } = completed.record as { id: string }
    // The schema allows blocking false; this writer files blocking requests only.
    if (!isBlockingRequest(completed.record as { blocking: boolean })) return refuse('must be true', 'blocking')
    // The id check and the append run under one lock, so two writers cannot both see the id free.
    return withLock(join(directory, lockFileName), policy, refuse, () =>
      appendLine(io, directory, join(directory, requestsFile), line, refuse, {
        admit: (existing) => (isRequestIdTaken(existing, id) ? refuse('must be unique', 'id') : { accepted: true }),
      }),
    )
  }
}
