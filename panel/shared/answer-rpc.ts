import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

// The input only types the call: the daemon owns every rule on the answer (answer-request.md), so a malformed
// answer reaches it and comes back as a refusal value, never as a client-side parse error.
export const answerRequestRpc = defineRpc({
  name: 'answer-request',
  input: z.strictObject({ workspaceId: z.string().min(1).max(256), requestId: z.string(), answer: z.string() }),
  output: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('answered'), delivered: z.boolean() }).readonly(),
    z
      .object({
        kind: z.literal('refused'),
        reason: z.enum(['unknown-worktree', 'invalid-answer', 'cannot-write', 'already-answered']),
      })
      .readonly(),
  ]),
})
