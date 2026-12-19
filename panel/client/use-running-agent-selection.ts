import { useEffect, useState } from 'react'
import type { z } from 'zod'
import type { getRunningAgentsRpc, selectAgentRpc } from '../shared/agent-selection-rpc.ts'

export type RunningAgentsReply = z.output<typeof getRunningAgentsRpc.output>
export type SelectAgentReply = z.output<typeof selectAgentRpc.output>
export type RunningAgentChoice = Extract<RunningAgentsReply, { kind: 'running-agents' }>['choices'][number]
export type RunningAgentSelection = Extract<SelectAgentReply, { kind: 'selected' }>['selection']

export type RunningAgentSelectionState = {
  readonly choices: readonly RunningAgentChoice[]
  readonly selected: RunningAgentSelection | null
  readonly choose: (chosenWorkspaceId: string) => Promise<boolean>
  readonly clear: () => void
}

export const useRunningAgentSelection = (
  getRunningAgents: (input: { workspaceId: string }) => Promise<RunningAgentsReply>,
  selectAgent: (input: { workspaceId: string; chosenWorkspaceId: string }) => Promise<SelectAgentReply>,
  workspaceId: string,
): RunningAgentSelectionState => {
  const [choices, setChoices] = useState<readonly RunningAgentChoice[]>([])
  const [selected, setSelected] = useState<RunningAgentSelection | null>(null)

  useEffect(() => {
    setSelected(null)
  }, [workspaceId])

  useEffect(() => {
    let active = true
    void getRunningAgents({ workspaceId }).then(
      (reply) => {
        if (!active) return
        setChoices(reply.kind === 'running-agents' ? reply.choices : [])
      },
      () => {
        if (active) setChoices([])
      },
    )
    return () => {
      active = false
    }
  }, [getRunningAgents, workspaceId])

  const choose = async (chosenWorkspaceId: string): Promise<boolean> => {
    try {
      const reply = await selectAgent({ workspaceId, chosenWorkspaceId })
      if (reply.kind !== 'selected') return false
      setSelected(reply.selection)
      return true
    } catch {
      return false
    }
  }

  const clear = (): void => setSelected(null)

  return { choices, selected, choose, clear }
}
