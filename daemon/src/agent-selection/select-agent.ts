import { z } from 'zod'
import { runningAgentChoiceOf, runningAgentChoicesOf } from '@agent-flow/core/active-issues'
import type { RunningAgentCandidate, RunningAgentChoice } from '@agent-flow/core/active-issues'
import type { ActiveIssueDescriptor, ActiveIssueSource } from '../active-issues'
import { workspaceDescriptorOf } from '../active-issues/workspace-descriptor'
import type { WorkspaceDescriptor } from '../active-issues/workspace-descriptor'
import { agentOnWorktree } from '../snapshot/agent-status'
import type { AgentSource } from '../snapshot/agent-status'
import { readAgentFlowFile } from '../snapshot/read-agent-flow-file'
import type { ReadIo } from '../snapshot/read-agent-flow-file'
import { realPathOf } from '../snapshot/worktree-root'

export type AgentSelectionRefusal = 'unknown-worktree' | 'ineligible-agent'

export type SelectAgentReply =
  | { readonly kind: 'selected'; readonly selection: RunningAgentChoice }
  | { readonly kind: 'refused'; readonly reason: AgentSelectionRefusal }

export type RunningAgentsReply =
  | { readonly kind: 'running-agents'; readonly choices: readonly RunningAgentChoice[] }
  | { readonly kind: 'refused'; readonly reason: 'unknown-worktree' }

export type AgentSelectionDeps = { readonly io: ReadIo }

const selectInput = z.strictObject({
  workspaceId: z.string().min(1).max(256),
  chosenWorkspaceId: z.string().min(1).max(256),
})

const listInput = z.strictObject({ workspaceId: z.string().min(1).max(256) })

const refusedUnknown: { readonly kind: 'refused'; readonly reason: 'unknown-worktree' } = {
  kind: 'refused',
  reason: 'unknown-worktree',
}

const refusedIneligible: { readonly kind: 'refused'; readonly reason: 'ineligible-agent' } = {
  kind: 'refused',
  reason: 'ineligible-agent',
}

const workspaceOf = async (
  workspaces: ActiveIssueSource,
  workspaceId: string,
): Promise<WorkspaceDescriptor | null> => {
  try {
    const descriptor = await workspaces.ref(workspaceId).refresh()
    return descriptor === null || descriptor === undefined ? null : workspaceDescriptorOf(descriptor)
  } catch {
    return null
  }
}

const listedOf = async (
  workspaces: ActiveIssueSource,
  projectId: string,
): Promise<readonly ActiveIssueDescriptor[]> => {
  try {
    const { entries } = await workspaces.list({ filter: { projectId } })
    return entries
  } catch {
    return []
  }
}

const agentStatusOn = async (agents: AgentSource, io: ReadIo, realWorktree: string): Promise<string> => {
  try {
    const agent = await agentOnWorktree(agents, io, realWorktree)
    return typeof agent?.status === 'string' ? agent.status : ''
  } catch {
    return ''
  }
}

const candidateOf = async (
  io: ReadIo,
  workspace: WorkspaceDescriptor,
  agents: AgentSource,
): Promise<RunningAgentCandidate | null> => {
  const realWorktree = realPathOf(io, workspace.worktreeRoot)
  if (realWorktree === null) return null
  return {
    workspaceId: workspace.workspaceId,
    name: workspace.name,
    title: workspace.title,
    projectId: workspace.projectId,
    agentStatus: await agentStatusOn(agents, io, realWorktree),
    plan: readAgentFlowFile(io, realWorktree, 'plan.json'),
  }
}

export const createSelectAgent =
  ({ io }: AgentSelectionDeps) =>
  async (request: unknown, workspaces: ActiveIssueSource, agents: AgentSource): Promise<SelectAgentReply> => {
    const parsed = selectInput.safeParse(request)
    if (!parsed.success) return refusedUnknown
    const current = await workspaceOf(workspaces, parsed.data.workspaceId)
    if (current === null || current.projectId.length === 0) return refusedUnknown
    const chosen = await workspaceOf(workspaces, parsed.data.chosenWorkspaceId)
    if (chosen === null) return refusedUnknown
    if (chosen.projectId !== current.projectId) return refusedIneligible
    const candidate = await candidateOf(io, chosen, agents)
    if (candidate === null) return refusedUnknown
    const selection = runningAgentChoiceOf(candidate, current.projectId)
    return selection === null ? refusedIneligible : { kind: 'selected', selection }
  }

export const createListRunningAgents =
  ({ io }: AgentSelectionDeps) =>
  async (request: unknown, workspaces: ActiveIssueSource, agents: AgentSource): Promise<RunningAgentsReply> => {
    const parsed = listInput.safeParse(request)
    if (!parsed.success) return refusedUnknown
    const current = await workspaceOf(workspaces, parsed.data.workspaceId)
    if (current === null || current.projectId.length === 0) return refusedUnknown
    const candidates: RunningAgentCandidate[] = []
    for (const descriptor of await listedOf(workspaces, current.projectId)) {
      const workspace = workspaceDescriptorOf(descriptor)
      if (workspace === null || workspace.projectId !== current.projectId) continue
      const candidate = await candidateOf(io, workspace, agents)
      if (candidate !== null) candidates.push(candidate)
    }
    return { kind: 'running-agents', choices: runningAgentChoicesOf(candidates, current.projectId) }
  }
