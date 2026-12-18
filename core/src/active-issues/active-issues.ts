import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { readPlanFile } from '../snapshot/agent-flow-file'

export type WorktreeCandidate = {
  readonly projectId: string
  readonly hostStatus?: string | null
  readonly plan: AgentFlowFile
}

export const MAX_ACTIVE_ISSUES = 20

export type ActiveWorktreeSelection<T extends WorktreeCandidate> = {
  readonly kept: readonly T[]
  readonly omitted: number
}

const hasUnfinishedPlan = (plan: AgentFlowFile): boolean => {
  const result = readPlanFile(plan)
  return result.accepted && result.plan.steps.some(({ status }) => status !== 'done')
}

export const activeWorktreesOf = <T extends WorktreeCandidate>(
  candidates: readonly T[],
  currentProjectId: string,
): ActiveWorktreeSelection<T> => {
  const active = candidates.filter(
    (candidate) =>
      candidate.projectId === currentProjectId &&
      candidate.hostStatus !== 'done' &&
      hasUnfinishedPlan(candidate.plan),
  )
  const kept = active.slice(0, MAX_ACTIVE_ISSUES)
  return { kept, omitted: active.length - kept.length }
}
