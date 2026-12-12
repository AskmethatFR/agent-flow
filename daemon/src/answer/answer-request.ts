import type * as NodeFs from 'node:fs'
import { join } from 'node:path'
import { wakeOf } from '@agent-flow/core/agent-state'
import type { Wake, WakeRecipient } from '@agent-flow/core/agent-state'
import { MAX_TEXT_LENGTH, isResponseIdTaken, validateResponses } from '@agent-flow/core/contracts'
import { DRIFT_ID_PREFIX, isListedDriftId, lostBaseOf, scopeRecordOf, scopeTamperOf, wideningOf } from '@agent-flow/core/drift'
import type { AgentFlowFile } from '@agent-flow/core/snapshot'
import { z } from 'zod'
import { agentOnWorktree } from '../snapshot/agent-status'
import type { AgentEntry, AgentSource } from '../snapshot/agent-status'
import type { WorkspaceReading, WorkspaceSource } from '../snapshot/get-snapshot'
import { hostStateFolderOf, readAgentFlowFile, readAnswerRecordIn, readScopeRuns, readStandardSteps } from '../snapshot/read-agent-flow-file'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { realPathOf, worktreeRootOf } from '../snapshot/worktree-root'
import { appendResponse } from './append-response'
import type { AppendIo } from './append-response'

// The agents the daemon lists to find the recipient, the host's own read of that agent just before the send,
// and the one send it makes to it.
export type AnswerAgents = AgentSource & {
  ref(agentId: string): {
    refresh(): Promise<{ readonly agent?: WakeRecipient | null } | null>
    send(text: string, options: Wake['options']): Promise<unknown>
  }
}

type Refusal = 'unknown-worktree' | 'invalid-answer' | 'cannot-write' | 'already-answered'

// A refusal carries a reason only, never a path or an error text (snapshot-rpc.md).
// `delivered` says a send was handed to the host, not that the agent got it.
export type AnswerReply =
  | { readonly kind: 'answered'; readonly delivered: boolean }
  | { readonly kind: 'refused'; readonly reason: Refusal }

type AnswerIo = ReadIo & AppendIo & Pick<typeof NodeFs, 'mkdirSync'>

export type AnswerRequestDeps = {
  readonly io: AnswerIo
  readonly now: () => Date
  // The home whose host state keeps the answer record; without it no drift item can be answered.
  // Optional so a test can reach the no-home refusal; the plugin always passes homedir().
  readonly home?: string
  // The environment that locates the operator's standard-steps.json (XDG_CONFIG_HOME); without it, the home's .config.
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly hostReadTimeoutMs?: number
}

// The bound on each host read the reply waits on, well under the host's own timeout of about 60 s.
const defaultHostReadTimeoutMs = 10_000

// The answer cap keeps one answer from filling responses.jsonl to its bound; both caps hold before the line is built.
// The cap counts characters (UTF-16 units), not bytes. The answer is one line with a visible character: a line
// feed or carriage return anywhere is refused, and an answer that is blank is refused; a valid one is never trimmed.
const input = z.strictObject({
  workspaceId: z.string().min(1).max(256),
  requestId: z.string().max(64),
  answer: z
    .string()
    .max(64 * 1024)
    .refine((answer) => !/[\r\n]/.test(answer) && /\S/.test(answer)),
})

// A drift answer's cap (the #219 security review): its record line stays far below a fiftieth of MAX_TEXT_LENGTH, about
// 6 KiB at worst once escaped, where the request cap would let it reach about 192 KiB.
const MAX_DRIFT_ANSWER_LENGTH = 1024

const refused = (reason: Refusal): AnswerReply => ({ kind: 'refused', reason })

// A host read the reply waits on gives nothing once `timeoutMs` passes: it counts as failed. The race keeps a handler
// on the abandoned read, so its late rejection is never unhandled, and its late result reaches nothing.
const withinBound = <T>(read: Promise<T>, timeoutMs: number): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), timeoutMs)
  })
  return Promise.race([read, late]).finally(() => clearTimeout(timer))
}

// The host calls below keep an empty catch: the house `catch { return undefined }` would be an
// equivalent mutant at the daemon's 100% mutation bar.
// A host that fails the lookup, or does not answer it in time, is as unknown as one that has no such workspace: no reading.
const readingOf = async (
  workspaces: WorkspaceSource,
  workspaceId: string,
  timeoutMs: number,
): Promise<WorkspaceReading | null | undefined> => {
  let reading: WorkspaceReading | null | undefined
  try {
    reading = await withinBound(workspaces.ref(workspaceId).refresh(), timeoutMs)
  } catch {}
  return reading
}

// A host that fails to list its agents, or does not list them in time, has no recipient: the answer stays saved, no wake.
const recipientOf = async (
  agents: AnswerAgents,
  io: ReadIo,
  realWorktree: string,
  timeoutMs: number,
): Promise<AgentEntry['agent'] | undefined> => {
  let agent: AgentEntry['agent'] | undefined
  try {
    agent = await withinBound(agentOnWorktree(agents, io, realWorktree), timeoutMs)
  } catch {}
  return agent
}

// The host's own read of the agent, taken just before the send: the list does not carry its permissions.
// A host that fails the read, does not read in time, or finds no agent, leaves no reading to judge.
const freshReadOf = async (agents: AnswerAgents, agentId: string, timeoutMs: number): Promise<WakeRecipient | undefined> => {
  let read: Awaited<ReturnType<ReturnType<AnswerAgents['ref']>['refresh']>> | undefined
  try {
    read = await withinBound(agents.ref(agentId).refresh(), timeoutMs)
  } catch {}
  // The reading counts only when it is of the agent the list named: another agent's state must not clear this one.
  return read?.agent?.id === agentId ? read.agent : undefined
}

// Started and never awaited: a send the host does not settle must not hold the reply (the awaited send
// times out at about 60 s). A send that fails, throws or is rejected is dropped: the answer stays saved.
const sendWake = async (agents: AnswerAgents, agentId: string, { text, options }: Wake): Promise<void> => {
  try {
    await agents.ref(agentId).send(text, options)
  } catch {}
}

// Runs once the answer is saved; true when a send was handed to the host. A wake that cannot be built or
// sent leaves the answer in responses.jsonl for the agent to read on its next wake or poll
// (docs/technical/paseo/messaging.md, "Consequences").
const wakeAgent = async (
  agents: AnswerAgents,
  io: ReadIo,
  realWorktree: string,
  requestId: string,
  timeoutMs: number,
): Promise<boolean> => {
  const agent = await recipientOf(agents, io, realWorktree, timeoutMs)
  // The host value is untrusted: only a non-empty text id reaches agents.ref.
  if (agent === undefined || typeof agent.id !== 'string' || agent.id === '') return false
  const requests = readAgentFlowFile(io, realWorktree, 'requests.jsonl')
  const fresh = await freshReadOf(agents, agent.id, timeoutMs)
  const wake = typeof requests === 'string' && fresh !== undefined ? wakeOf(requests, requestId, fresh) : null
  if (wake === null) return false
  void sendWake(agents, agent.id, wake)
  return true
}

// The answer record (drift-approval.md): the daemon's own copy of each drift answer line, in the worktree's host state
// folder. Null when there is none to write to: no home, a home that does not resolve or puts the folder inside the
// worktree, or a folder of the chain that cannot be made. Each folder is made 0700 one at a time, and must then be a
// real directory, not a link, so no folder is ever made through a link (capture/shared/src/shared/host-state.ts).
const recordFolderOf = (io: AnswerIo, home: string | undefined, realWorktree: string): string | null => {
  if (home === undefined) return null
  const state = hostStateFolderOf(io, home, realWorktree)
  if ('unavailable' in state) return null
  for (const folder of state.chain) {
    try {
      io.mkdirSync(folder, { mode: 0o700 })
    } catch {}
    if (!isRealFolder(io, folder)) return null
  }
  return state.folder
}

// A folder that could not be made, or is a link or a file, is no folder to go down into.
const isRealFolder = (io: AnswerIo, folder: string): boolean => {
  let real = false
  try {
    real = io.lstatSync(folder).isDirectory()
  } catch {}
  return real
}

// The append adds at most a separator and a line feed to the line; a record that cannot take them refuses it whole.
const recordTakes = (record: AgentFlowFile, line: string): boolean =>
  typeof record !== 'string' || Buffer.byteLength(record) + Buffer.byteLength(line) + 2 <= MAX_TEXT_LENGTH

export const createAnswerRequest =
  ({ io, now, home, env, hostReadTimeoutMs = defaultHostReadTimeoutMs }: AnswerRequestDeps) =>
  async (request: unknown, workspaces: WorkspaceSource, agents: AnswerAgents): Promise<AnswerReply> => {
    const parsed = input.safeParse(request)
    if (!parsed.success) return refused('invalid-answer')
    const { workspaceId, requestId, answer } = parsed.data
    // The frozen schema is checked before the workspace is looked up or any path is resolved.
    const line = JSON.stringify({ id: requestId, at: now().toISOString(), answer })
    if (!validateResponses(line).accepted) return refused('invalid-answer')
    const drift = requestId.startsWith(DRIFT_ID_PREFIX)
    if (drift && answer.length > MAX_DRIFT_ANSWER_LENGTH) return refused('invalid-answer')
    const worktreeRoot = worktreeRootOf(await readingOf(workspaces, workspaceId, hostReadTimeoutMs))
    if (worktreeRoot === null) return refused('unknown-worktree')
    const realWorktree = realPathOf(io, worktreeRoot)
    if (realWorktree === null) return refused('unknown-worktree')
    // From this read to the append nothing awaits: two answers sent at the same moment cannot both pass the check.
    // A missing file answers nothing yet; one that cannot be read is never taken as unanswered.
    // A drift item is answered once the daemon's answer record holds its id: a line of responses.jsonl, which an
    // agent can write, neither answers it nor blocks its answer (drift-approval.md). Every refusal of the record comes
    // before the worktree write; from this read to the record's append nothing awaits either.
    const recordFolder = drift ? recordFolderOf(io, home, realWorktree) : null
    if (drift && recordFolder === null) return refused('cannot-write')
    const answers =
      recordFolder === null ? readAgentFlowFile(io, realWorktree, 'responses.jsonl') : readAnswerRecordIn(io, recordFolder)
    if (typeof answers === 'string') {
      if (isResponseIdTaken(answers, requestId)) return refused('already-answered')
    } else if (answers.unavailable !== 'missing') return refused('cannot-write')
    if (recordFolder !== null) {
      // A record folder exists only for a home (recordFolderOf).
      const standardSteps = readStandardSteps(io, env ?? {}, home as string, realWorktree)
      // The record already read above, so the RPC lists the same widening offers as the snapshot.
      const { record } = scopeRecordOf(readScopeRuns(io, home as string, realWorktree), answers)
      const issueLevel = [
        ...scopeTamperOf(record, readAgentFlowFile(io, realWorktree, 'scope.json')),
        ...wideningOf(record),
        ...lostBaseOf(record),
      ]
      if (!isListedDriftId(readAgentFlowFile(io, realWorktree, 'plan.json'), standardSteps, requestId, issueLevel)) {
        return refused('invalid-answer')
      }
      if (!recordTakes(answers, line)) return refused('cannot-write')
    }
    const directory = join(realWorktree, '.agent-flow')
    if (!appendResponse(io, directory, join(directory, 'responses.jsonl'), line)) return refused('cannot-write')
    // The worktree line first, then the record (drift-approval.md, "Write order").
    if (recordFolder !== null && !appendResponse(io, recordFolder, join(recordFolder, 'answers.jsonl'), line)) {
      return refused('cannot-write')
    }
    // The wake goes only after the answer is saved.
    return { kind: 'answered', delivered: await wakeAgent(agents, io, realWorktree, requestId, hostReadTimeoutMs) }
  }
