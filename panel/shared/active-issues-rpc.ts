import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { SnapshotSchema } from './snapshot-rpc.ts'

const ActiveIssueEntrySchema = z
  .strictObject({
    workspaceId: z.string(),
    snapshot: SnapshotSchema,
    label: z.string().optional(),
  })
  .readonly()

export const getActiveIssuesRpc = defineRpc({
  name: 'get-active-issues',
  input: z.strictObject({ workspaceId: z.string().min(1).max(256) }),
  output: z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('active-issues'),
        entries: z.array(ActiveIssueEntrySchema).readonly(),
        omittedActiveIssues: z.number().int().nonnegative(),
      })
      .readonly(),
    z.object({ kind: z.literal('refused'), reason: z.literal('unknown-worktree') }).readonly(),
  ]),
})
