import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { SnapshotSchema } from './snapshot-rpc.ts'

const ActiveIssueEntrySchema = z
  .strictObject({
    workspaceId: z.string().max(256),
    snapshot: SnapshotSchema,
    attention: z.enum(['progressing', 'waiting_on_you', 'looping', 'unknown']),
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
        scope: z.enum(['current-project', 'current-workspace-only']),
        entries: z.array(ActiveIssueEntrySchema).max(20).readonly(),
        omittedActiveIssues: z.number().int().nonnegative(),
        attentionRefresh: z.enum(['poll', 'push']),
      })
      .readonly(),
    z.object({ kind: z.literal('refused'), reason: z.literal('unknown-worktree') }).readonly(),
  ]),
})
