import { join } from 'node:path'
import { validateResponses } from '@agent-flow/core/contracts'
import { z } from 'zod'
import type { AgentSource } from '../snapshot/agent-status'
import type { WorkspaceReading, WorkspaceSource } from '../snapshot/get-snapshot'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { realPathOf, worktreeRootOf } from '../snapshot/worktree-root'
import { appendResponse } from './append-response'
import type { AppendIo } from './append-response'

type Refusal = 'unknown-worktree' | 'invalid-answer' | 'cannot-write'

// A refusal carries a reason only, never a path or an error text (snapshot-rpc.md).
export type AnswerReply =
  | { readonly kind: 'answered' }
  | { readonly kind: 'refused'; readonly reason: Refusal }

export type AnswerRequestDeps = {
  readonly io: ReadIo & AppendIo
  readonly now: () => Date
}

const input = z.strictObject({
  workspaceId: z.string().min(1).max(256),
  requestId: z.string(),
  answer: z.string(),
})

const refused = (reason: Refusal): AnswerReply => ({ kind: 'refused', reason })

type Lookup = { readonly reading: WorkspaceReading | null | undefined }

const lookupOf = async (workspaces: WorkspaceSource, workspaceId: string): Promise<Lookup | null> => {
  try {
    return { reading: await workspaces.ref(workspaceId).refresh() }
  } catch {
    return null
  }
}

export const createAnswerRequest =
  ({ io, now }: AnswerRequestDeps) =>
  // The agents are read from the wake step on; the answer is persisted first, whatever they are.
  async (request: unknown, workspaces: WorkspaceSource, _agents: AgentSource): Promise<AnswerReply> => {
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused('invalid-answer')
    const { workspaceId, requestId, answer } = parsed.data
    const found = await lookupOf(workspaces, workspaceId)
    if (found === null) return refused('unknown-worktree')
    const worktreeRoot = worktreeRootOf(found.reading)
    if (worktreeRoot === null) return refused('unknown-worktree')
    const realWorktree = realPathOf(io, worktreeRoot)
    if (realWorktree === null) return refused('unknown-worktree')
    const line = JSON.stringify({ id: requestId, at: now().toISOString(), answer })
    if (!validateResponses(line).accepted) return refused('invalid-answer')
    const directory = join(realWorktree, '.agent-flow')
    return appendResponse(io, directory, join(directory, 'responses.jsonl'), line)
      ? { kind: 'answered' }
      : refused('cannot-write')
  }
