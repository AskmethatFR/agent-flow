import type { TimeSpent } from './time-spent'

// A leaf module: drift.ts and snapshot.ts both use this type, and snapshot.ts imports drift.ts.
export type QueuedRequest = {
  readonly id: string
  // null for an issue-level item, shown as "Issue-level" (Q8).
  readonly step: string | null
  readonly role: string
  readonly type: string
  readonly text: string
  readonly options: readonly string[]
  readonly blocking: boolean
  readonly waitingTime: TimeSpent | null
  // request: a line of requests.jsonl; detected: a drift item core computed, never written.
  readonly origin: 'request' | 'detected'
}
