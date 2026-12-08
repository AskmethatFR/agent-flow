import { join } from 'node:path'
import { wakeOf } from '@agent-flow/core/agent-state'
import type { Wake } from '@agent-flow/core/agent-state'
import { validateResponses } from '@agent-flow/core/contracts'
import { z } from 'zod'
import { agentOnWorktree } from '../snapshot/agent-status'
import type { AgentEntry, AgentSource } from '../snapshot/agent-status'
import type { WorkspaceReading, WorkspaceSource } from '../snapshot/get-snapshot'
import { readAgentFlowFile } from '../snapshot/read-agent-flow-file'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { realPathOf, worktreeRootOf } from '../snapshot/worktree-root'
import { appendResponse } from './append-response'
import type { AppendIo } from './append-response'

// The agents the daemon lists to find the recipient, and the one send it makes to it.
export type AnswerAgents = AgentSource & {
  ref(agentId: string): { send(text: string, options: Wake['options']): Promise<unknown> }
}

type Refusal = 'unknown-worktree' | 'invalid-answer' | 'cannot-write'

// A refusal carries a reason only, never a path or an error text (snapshot-rpc.md).
export type AnswerReply =
  | { readonly kind: 'answered' }
  | { readonly kind: 'refused'; readonly reason: Refusal }

export type AnswerRequestDeps = {
  readonly io: ReadIo & AppendIo
  readonly now: () => Date
}

// The answer cap keeps one answer from filling responses.jsonl to its bound; both caps hold before the line is built.
const input = z.strictObject({
  workspaceId: z.string().min(1).max(256),
  requestId: z.string().max(64),
  answer: z.string().max(64 * 1024),
})

const refused = (reason: Refusal): AnswerReply => ({ kind: 'refused', reason })

// The two host lookups below keep an empty catch: the house `catch { return undefined }` would be an
// equivalent mutant at the daemon's 100% mutation bar.
// A host that fails the lookup is as unknown as one that has no such workspace: no reading.
const readingOf = async (workspaces: WorkspaceSource, workspaceId: string): Promise<WorkspaceReading | null | undefined> => {
  let reading: WorkspaceReading | null | undefined
  try {
    reading = await workspaces.ref(workspaceId).refresh()
  } catch {}
  return reading
}

// A host that fails to list its agents has no recipient: the answer stays saved, no wake.
const recipientOf = async (
  agents: AnswerAgents,
  io: ReadIo,
  realWorktree: string,
): Promise<AgentEntry['agent'] | undefined> => {
  let agent: AgentEntry['agent'] | undefined
  try {
    agent = await agentOnWorktree(agents, io, realWorktree)
  } catch {}
  return agent
}

// Runs once the answer is saved. A wake that cannot be built or sent leaves the answer in responses.jsonl
// for the agent to read on its next wake or poll (docs/technical/paseo/messaging.md, "Consequences").
const wakeAgent = async (agents: AnswerAgents, io: ReadIo, realWorktree: string, requestId: string): Promise<void> => {
  const agent = await recipientOf(agents, io, realWorktree)
  // The host value is untrusted: only a non-empty text id reaches agents.ref.
  if (agent === undefined || typeof agent.id !== 'string' || agent.id === '') return
  const requests = readAgentFlowFile(io, realWorktree, 'requests.jsonl')
  const wake = typeof requests === 'string' ? wakeOf(requests, requestId, agent) : null
  if (wake === null) return
  const { text, options } = wake
  try {
    await agents.ref(agent.id).send(text, options)
  } catch {}
}

export const createAnswerRequest =
  ({ io, now }: AnswerRequestDeps) =>
  async (request: unknown, workspaces: WorkspaceSource, agents: AnswerAgents): Promise<AnswerReply> => {
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused('invalid-answer')
    const { workspaceId, requestId, answer } = parsed.data
    // The frozen schema is checked before the workspace is looked up or any path is resolved.
    const line = JSON.stringify({ id: requestId, at: now().toISOString(), answer })
    if (!validateResponses(line).accepted) return refused('invalid-answer')
    const worktreeRoot = worktreeRootOf(await readingOf(workspaces, workspaceId))
    if (worktreeRoot === null) return refused('unknown-worktree')
    const realWorktree = realPathOf(io, worktreeRoot)
    if (realWorktree === null) return refused('unknown-worktree')
    const directory = join(realWorktree, '.agent-flow')
    if (!appendResponse(io, directory, join(directory, 'responses.jsonl'), line)) return refused('cannot-write')
    // The wake goes only after the answer is saved.
    await wakeAgent(agents, io, realWorktree, requestId)
    return { kind: 'answered' }
  }
