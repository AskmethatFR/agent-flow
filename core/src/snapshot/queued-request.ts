import type { TimeSpent } from './time-spent'

export const LONG_WAIT_MILLISECONDS = 30 * 60_000

// #348 S9: a request's wait reads in whole minutes ("68 min"), however long; a step's time keeps its hours.
export const waitingLabelOf = (milliseconds: number): string => {
  const minutes = Math.floor(milliseconds / 60_000)
  return minutes < 1 ? '< 1 min' : `${minutes} min`
}

// #348 S11: the snapshot marks a long wait; every surface colours the wait from that mark, never from a clock.
export const isLongWait = (waitingTime: TimeSpent | null): boolean =>
  waitingTime !== null && waitingTime.milliseconds >= LONG_WAIT_MILLISECONDS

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
  // #349: the title of the plan step the item is attached to; absent when it has none.
  readonly stepTitle?: string
  // #348: true when the request has waited 30 minutes or more; absent otherwise.
  readonly longWait?: boolean
  // request: a line of requests.jsonl; detected: a drift item core computed, never written.
  readonly origin: 'request' | 'detected'
}
