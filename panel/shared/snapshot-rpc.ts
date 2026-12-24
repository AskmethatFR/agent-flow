import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

const ContractErrorSchema = z.object({
  file: z.string(),
  location: z.union([z.string(), z.number(), z.null()]),
  field: z.string().nullable(),
  message: z.string(),
}).readonly()

const SnapshotDecisionSchema = z.object({
  title: z.string(),
  why: z.string(),
  rejected: z.array(z.string()).readonly(),
  role: z.string(),
  model: z.string().nullable().optional(),
  // Additive and optional: a snapshot reader from before #375 carries no kind.
  kind: z.enum(['decision', 'step_event', 'question', 'deviation']).optional(),
  confidence: z.enum(['high', 'medium', 'low']),
  // Additive and optional: the entry's local time HH:MM, or null when the host gives no offset.
  at: z.string().nullable().optional(),
}).readonly()

const SnapshotFactSchema = z.object({
  origin: z.enum(['verified', 'declared', 'observed', 'contradicted']),
  source: z.string(),
  label: z.string(),
  // #381: additive and optional — how long before the snapshot the tool ran; absent when no run time is known.
  age: z.string().optional(),
}).readonly()

const CiFactSchema = z.object({
  origin: z.literal('verified'),
  source: z.string(),
  headCommit: z.string(),
  state: z.enum(['passed', 'failed', 'pending']),
}).readonly()

const TimeSpentSchema = z.object({ milliseconds: z.number(), label: z.string() }).readonly().nullable()

const QueuedRequestSchema = z.object({
  id: z.string(),
  // null for an issue-level drift item (Q8): not additive, a client reading a string breaks on it.
  step: z.string().nullable(),
  role: z.string(),
  type: z.string(),
  text: z.string(),
  options: z.array(z.string()).readonly(),
  blocking: z.boolean(),
  waitingTime: TimeSpentSchema,
  // #349: additive and optional — the title of the plan step the item is attached to; absent when it has none.
  stepTitle: z.string().optional(),
  // #348: additive and optional — true when the snapshot marks the wait as long; the panel colours it from this mark.
  longWait: z.boolean().optional(),
  origin: z.enum(['request', 'detected']),
}).readonly()

const SnapshotStepSchema = z.object({
  id: z.string(),
  title: z.string(),
  role: z.string(),
  status: z.enum(['todo', 'in_progress', 'done']),
  origin: z.enum(['planned', 'proposed', 'observed']),
  timeSpent: TimeSpentSchema,
  decisions: z.array(SnapshotDecisionSchema).readonly(),
  omittedDecisions: z.number().int().nonnegative(),
  facts: z.array(SnapshotFactSchema).readonly(),
  omittedFacts: z.number().int().nonnegative(),
  ranTool: z.boolean(),
  // S22 (epic #213): additive and optional — a step reader that knows no looping reads `undefined`.
  looping: z.boolean().optional(),
  // #348: additive and optional — absent when no pending item waits on the step.
  pendingCount: z.number().int().nonnegative().optional(),
}).readonly()

const SnapshotSummarySchema = z
  .object({
    segments: z.array(z.enum(['todo', 'in_progress', 'done', 'contradicted'])).readonly(),
    stepPosition: z.string().optional(),
    stepTitle: z.string().optional(),
    stepTime: z.string().optional(),
    scenarios: z.string().optional(),
    contradictedClaims: z.string().optional(),
    proposedSteps: z.string().optional(),
    waiting: z.string().optional(),
  })
  .readonly()

export const SnapshotSchema = z.object({
  issue: z.string().nullable(),
  title: z.string().nullable(),
  // #380: additive and optional — the worktree's checked-out branch, bounded and control-free; null when unreadable.
  worktreeBranch: z.string().nullable().optional(),
  verdict: z.string().optional(),
  // #396: additive and optional — absent when no plan is readable.
  summary: SnapshotSummarySchema.optional(),
  scenarios: z.object({ green: z.number(), total: z.number() }).readonly().optional(),
  steps: z.array(SnapshotStepSchema).readonly(),
  stepSource: z.literal('observed').optional(),
  currentStepId: z.string().nullable(),
  // #379: additive and optional — absent when no plan step is in progress.
  stepPosition: z.string().optional(),
  currentAgent: z
    .object({ role: z.string(), state: z.enum(['running', 'stopped', 'unknown']) })
    .readonly()
    .nullable(),
  // #355: additive and optional, absent when no plan is readable; the state is the text core writes.
  agents: z
    .array(
      z
        .object({
          role: z.string(),
          label: z.string(),
          state: z.string(),
          model: z.string().optional(),
          // Only on a Running row: whether its current step loops.
          loop: z.enum(['Looping', 'No loop']).optional(),
        })
        .readonly(),
    )
    .readonly()
    .optional(),
  ci: CiFactSchema.nullable(),
  unattachedFacts: z.array(SnapshotFactSchema).readonly(),
  omittedUnattachedFacts: z.number().int().nonnegative(),
  queue: z.array(QueuedRequestSchema).readonly(),
  omittedRequests: z.number().int().nonnegative(),
  pendingTotal: z.number().int().nonnegative().optional(),
  requestsUnreadable: z.boolean(),
  errors: z.array(ContractErrorSchema).readonly(),
}).readonly()

export const getSnapshotRpc = defineRpc({
  name: 'get-snapshot',
  input: z.strictObject({ workspaceId: z.string().min(1).max(256) }),
  output: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('snapshot'), snapshot: SnapshotSchema }).readonly(),
    z.object({ kind: z.literal('refused'), reason: z.literal('unknown-worktree') }).readonly(),
  ]),
})
