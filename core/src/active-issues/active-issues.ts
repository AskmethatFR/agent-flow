import type { AgentFlowFile } from '../snapshot/agent-flow-file'
import { readPlanFile } from '../snapshot/agent-flow-file'
import { isEligibleRunningAgent } from './running-agent'

export type WorktreeCandidate = {
  readonly projectId: string
  readonly hostStatus?: string | null
  readonly agentStatus?: string | null
  readonly plan: AgentFlowFile
}

export type WorktreeHeader = {
  readonly projectId: string
  readonly hostStatus?: string | null
}

export const belongsToActiveProjectOf = (
  { projectId, hostStatus }: WorktreeHeader,
  currentProjectId: string,
): boolean => projectId === currentProjectId && hostStatus !== 'done'

export const MAX_ACTIVE_ISSUES = 20
export const ACTIVE_ISSUES_REFRESH_BOUND_MS = 2_000

export type AttentionRefresh = 'poll' | 'push'

export type AttentionRefreshSignals = {
  readonly elapsedMs: number
  readonly omittedActiveIssues: number
}

export const attentionRefreshOf = ({ elapsedMs, omittedActiveIssues }: AttentionRefreshSignals): AttentionRefresh =>
  elapsedMs > ACTIVE_ISSUES_REFRESH_BOUND_MS || omittedActiveIssues > 0 ? 'push' : 'poll'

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
      belongsToActiveProjectOf(candidate, currentProjectId) &&
      (hasUnfinishedPlan(candidate.plan) ||
        isEligibleRunningAgent(
          {
            projectId: candidate.projectId,
            agentStatus: candidate.agentStatus ?? '',
            plan: candidate.plan,
          },
          currentProjectId,
        )),
  )
  const kept = active.slice(0, MAX_ACTIVE_ISSUES)
  return { kept, omitted: active.length - kept.length }
}
