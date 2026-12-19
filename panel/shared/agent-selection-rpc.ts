import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

const RunningAgentChoiceSchema = z
  .strictObject({
    workspaceId: z.string().min(1).max(256),
    label: z.string(),
    state: z.literal('running'),
  })
  .readonly()

const UnknownWorktreeSchema = z
  .strictObject({ kind: z.literal('refused'), reason: z.literal('unknown-worktree') })
  .readonly()

export const getRunningAgentsRpc = defineRpc({
  name: 'get-running-agents',
  input: z.strictObject({ workspaceId: z.string().min(1).max(256) }),
  output: z.discriminatedUnion('kind', [
    z
      .strictObject({
        kind: z.literal('running-agents'),
        choices: z.array(RunningAgentChoiceSchema).max(20).readonly(),
      })
      .readonly(),
    UnknownWorktreeSchema,
  ]),
})

export const selectAgentRpc = defineRpc({
  name: 'select-agent',
  input: z.strictObject({
    workspaceId: z.string().min(1).max(256),
    chosenWorkspaceId: z.string().min(1).max(256),
  }),
  output: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('selected'), selection: RunningAgentChoiceSchema }).readonly(),
    z
      .strictObject({ kind: z.literal('refused'), reason: z.enum(['unknown-worktree', 'ineligible-agent']) })
      .readonly(),
  ]),
})
