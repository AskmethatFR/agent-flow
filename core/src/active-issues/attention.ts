import { isBlockingRequest } from '../contracts'
import type { Snapshot } from '../snapshot'

export type IssueAttention = 'progressing' | 'waiting_on_you' | 'looping' | 'unknown'

export type AttentionSignals = {
  readonly hostStatus?: string | null
  readonly snapshot: Snapshot
}

export const attentionOf = ({ hostStatus, snapshot }: AttentionSignals): IssueAttention => {
  if (hostStatus === 'failed' || snapshot.errors.length > 0 || snapshot.requestsUnreadable) return 'unknown'
  if (snapshot.omittedRequests > 0) return 'unknown'
  if (hostStatus === 'needs_input' || snapshot.queue.some(isBlockingRequest)) return 'waiting_on_you'
  if (snapshot.steps.some(({ looping }) => looping === true)) return 'looping'
  return 'progressing'
}
