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
  readonly refused: boolean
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
  const [refused, setRefused] = useState(false)
  // Bumped on a refusal, so that the list is read again.
  const [refusals, setRefusals] = useState(0)

  useEffect(() => {
    setSelected(null)
    setRefused(false)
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
  }, [getRunningAgents, workspaceId, refusals])

  const choose = async (chosenWorkspaceId: string): Promise<boolean> => {
    try {
      const reply = await selectAgent({ workspaceId, chosenWorkspaceId })
      setRefused(reply.kind !== 'selected')
      if (reply.kind !== 'selected') {
        setRefusals((count) => count + 1)
        return false
      }
      setSelected(reply.selection)
      return true
    } catch {
      return false
    }
  }

  const clear = (): void => {
    setSelected(null)
    setRefused(false)
  }

  return { choices, selected, refused, choose, clear }
}
