import { displayStateOf } from '../agent-state/agent-state'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { readPlanFile } from '../snapshot/agent-flow-file'

export type RunningAgentCandidate = {
  readonly workspaceId: string
  readonly name?: string | undefined
  readonly title?: string | null | undefined
  readonly projectId: string
  readonly agentStatus: string
  readonly plan: AgentFlowFile
}

export type RunningAgentChoice = {
  readonly workspaceId: string
  readonly label: string
  readonly state: 'running'
}

export const MAX_RUNNING_AGENTS = 20

export const runningAgentLabelOf = ({
  workspaceId,
  name,
  title,
}: Pick<RunningAgentCandidate, 'workspaceId' | 'name' | 'title'>): string =>
  [title, name].map((text) => text?.trim()).find((text) => text && text !== workspaceId) ?? 'Unnamed workspace'

export const isPlanLess = (plan: AgentFlowFile): boolean => !readPlanFile(plan).accepted

export const isEligibleRunningAgent = (
  candidate: Pick<RunningAgentCandidate, 'projectId' | 'agentStatus' | 'plan'>,
  currentProjectId: string,
): boolean =>
  candidate.projectId === currentProjectId &&
  isPlanLess(candidate.plan) &&
  displayStateOf(candidate.agentStatus) === 'running'

export const runningAgentChoiceOf = (
  candidate: RunningAgentCandidate,
  currentProjectId: string,
): RunningAgentChoice | null => {
  const eligible = isEligibleRunningAgent(candidate, currentProjectId)
  return eligible
    ? { workspaceId: candidate.workspaceId, label: runningAgentLabelOf(candidate), state: 'running' }
    : null
}

export const runningAgentChoicesOf = (
  candidates: readonly RunningAgentCandidate[],
  currentProjectId: string,
): readonly RunningAgentChoice[] =>
  candidates
    .flatMap((candidate) => {
      const choice = runningAgentChoiceOf(candidate, currentProjectId)
      return choice === null ? [] : [choice]
    })
    .slice(0, MAX_RUNNING_AGENTS)
