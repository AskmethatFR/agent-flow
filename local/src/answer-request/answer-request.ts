import { join } from 'node:path'
import { belongsToActiveProjectOf } from '@agent-flow/core/active-issues'
import { isResponseIdTaken, validateResponses } from '@agent-flow/core/contracts'
import { appendResponse } from '@agent-flow/daemon/answer'
import type { AppendIo } from '@agent-flow/daemon/answer'
import { readAgentFlowFile, realPathOf } from '@agent-flow/daemon/snapshot'
import type { ReadIo } from '@agent-flow/daemon/snapshot'
import type { LocalWorktreeSource } from '../active-issues/source'
import { localWorktreeOf } from '../active-issues/worktrees'
import type { LocalOperatorGate } from './operator-gate'

export type AnswerRequest = {
  readonly workspaceId: string
  readonly requestId: string
  readonly answer: string
}

export type AnswerReply =
  | { readonly kind: 'answered'; readonly delivered: boolean }
  | { readonly kind: 'refused'; readonly reason: Refusal }

type Refusal = 'unknown-worktree' | 'invalid-answer' | 'cannot-write' | 'already-answered' | 'unauthenticated'

export type AnswerRequestDeps = {
  readonly io: ReadIo & AppendIo
  readonly now: () => Date
}

const invalidAnswer: AnswerReply = { kind: 'refused', reason: 'invalid-answer' }
const unknownWorktree: AnswerReply = { kind: 'refused', reason: 'unknown-worktree' }
const cannotWrite: AnswerReply = { kind: 'refused', reason: 'cannot-write' }
const unauthenticated: AnswerReply = { kind: 'refused', reason: 'unauthenticated' }

const hasRequestKeys = (request: unknown): request is Record<string, unknown> =>
  typeof request === 'object' &&
  request !== null &&
  !Array.isArray(request) &&
  Object.keys(request).sort().join(',') === 'answer,requestId,workspaceId'

const isAnswerRequest = (request: unknown): request is AnswerRequest => {
  if (!hasRequestKeys(request)) return false
  const { workspaceId, requestId, answer } = request
  if (typeof workspaceId !== 'string' || typeof requestId !== 'string') return false
  if (typeof answer !== 'string') return false
  if (answer.length > 64 * 1024) return false
  if (/[\r\n]/.test(answer)) return false
  return /\S/.test(answer)
}

const lineOf = (request: AnswerRequest, now: () => Date): string | null => {
  const line = JSON.stringify({ id: request.requestId, at: now().toISOString(), answer: request.answer })
  if (!validateResponses(line).accepted) return null
  return line
}

const admittedRealPathOf = async (
  io: ReadIo,
  workspaceId: string,
  source: LocalWorktreeSource,
): Promise<string | null> => {
  const current = await source.current()
  if (current === null || current === undefined) return null
  const { entries } = await source.list(current.projectId)
  const selected = entries.find((descriptor) => descriptor.id === workspaceId)
  if (selected === undefined) return null
  const worktree = localWorktreeOf(selected)
  if (worktree === null) return null
  if (
    !belongsToActiveProjectOf(
      { projectId: worktree.projectId, hostStatus: worktree.status },
      current.projectId,
    )
  ) {
    return null
  }
  return realPathOf(io, worktree.worktreeRoot)
}

const admittedBy = async (gate: LocalOperatorGate): Promise<boolean> => {
  try {
    return (await gate()) === true
  } catch {
    return false
  }
}

const answerRequestOf =
  ({ io, now }: AnswerRequestDeps) =>
  async (request: AnswerRequest, source: LocalWorktreeSource): Promise<AnswerReply> => {
    const line = lineOf(request, now)
    if (line === null) return invalidAnswer
    const realWorktree = await admittedRealPathOf(io, request.workspaceId, source)
    if (realWorktree === null) return unknownWorktree
    const answers = readAgentFlowFile(io, realWorktree, 'responses.jsonl')
    if (typeof answers === 'string') {
      if (isResponseIdTaken(answers, request.requestId)) {
        return { kind: 'refused', reason: 'already-answered' }
      }
    } else if (answers.unavailable !== 'missing') {
      return cannotWrite
    }
    const directory = join(realWorktree, '.agent-flow')
    if (!appendResponse(io, directory, join(directory, 'responses.jsonl'), line)) return cannotWrite
    return { kind: 'answered', delivered: false }
  }

export const createAnswerRequest = (deps: AnswerRequestDeps) => {
  const answer = answerRequestOf(deps)
  return async (
    request: unknown,
    source: LocalWorktreeSource,
    gate: LocalOperatorGate,
  ): Promise<AnswerReply> => {
    if (!(await admittedBy(gate))) return unauthenticated
    if (!isAnswerRequest(request)) return invalidAnswer
    return answer(request, source)
  }
}
