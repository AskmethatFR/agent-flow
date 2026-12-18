import { factEntriesOf } from '@agent-flow/core/snapshot'
import type { AgentFlowFile, SnapshotFiles } from '@agent-flow/core/snapshot'
import { readAgentFlowFile, readAnswerRecord, readHostRecord, readScopeRuns, readStandardSteps } from './read-agent-flow-file'
import type { ReadIo } from './read-agent-flow-file'

export type SnapshotInputDeps = {
  readonly io: ReadIo
  readonly home: string
  readonly env?: Readonly<Record<string, string | undefined>>
}

export type SnapshotInputFiles = SnapshotFiles & {
  readonly scopeRuns: AgentFlowFile
}

export const readSnapshotFiles = (
  { io, home, env }: SnapshotInputDeps,
  realWorktree: string,
  plan: AgentFlowFile = readAgentFlowFile(io, realWorktree, 'plan.json'),
): SnapshotInputFiles => {
  const decisions = readAgentFlowFile(io, realWorktree, 'decisions.jsonl')
  const requests = readAgentFlowFile(io, realWorktree, 'requests.jsonl')
  const responses = readAgentFlowFile(io, realWorktree, 'responses.jsonl')
  const verifiedFacts = factEntriesOf(
    readAgentFlowFile(io, realWorktree, 'verified-facts.jsonl'),
    readHostRecord(io, home, realWorktree),
  )
  const scopeRuns = readScopeRuns(io, home, realWorktree)
  return {
    plan,
    decisions,
    verifiedFacts,
    unattachedEntries: verifiedFacts.unattached,
    requests,
    responses,
    answerRecord: readAnswerRecord(io, home, realWorktree),
    ...(env === undefined ? {} : { standardSteps: readStandardSteps(io, env, home, realWorktree) }),
    scopeRuns,
    scopeFile: readAgentFlowFile(io, realWorktree, 'scope.json'),
  }
}
