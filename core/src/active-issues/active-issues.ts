import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { readPlanFile } from '../snapshot/agent-flow-file'

export type WorktreeCandidate = {
  readonly projectId: string
  readonly hostStatus?: string | null
  readonly plan: AgentFlowFile
}

const hasUnfinishedPlan = (plan: AgentFlowFile): boolean => {
  const result = readPlanFile(plan)
  return result.accepted && result.plan.steps.some(({ status }) => status !== 'done')
}

export const activeWorktreesOf = <T extends WorktreeCandidate>(
  candidates: readonly T[],
  currentProjectId: string,
): T[] =>
  candidates.filter(
    (candidate) =>
      candidate.projectId === currentProjectId &&
      candidate.hostStatus !== 'done' &&
      hasUnfinishedPlan(candidate.plan),
  )
