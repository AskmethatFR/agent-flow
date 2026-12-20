import type { ObservedEntry } from '@agent-flow/core/snapshot'
import type { SnapshotAgentSource, TimelineEntry, TimelineRefetchOptions } from './get-snapshot'

export type ObservationClock = { readonly now: () => Date }

const MAX_TRACKED_AGENTS = 50

type Timing = NonNullable<ObservedEntry['timing']>

type Tracked = { readonly receivedAt: string; readonly endedAt: string | null; gapped: boolean }

type LaunchReading = { readonly key: string; readonly running: boolean }

type Timeline = {
  refetch(options?: TimelineRefetchOptions): Promise<{ readonly entries?: readonly TimelineEntry[] }>
}

const recordOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null

const readingOf = (entry: TimelineEntry): LaunchReading | null => {
  const item = recordOf(entry.item)
  if (item === null) return null
  const key = item.callId
  if (typeof key !== 'string') return null
  return { key, running: item.status === 'running' }
}

// A launch seen running is received live; a completed one is history unless it was received before.
const advanceOf = (reading: LaunchReading, previous: Tracked | undefined, at: string): Tracked | null => {
  if (reading.running) return { receivedAt: previous?.receivedAt ?? at, endedAt: null, gapped: false }
  if (previous === undefined || previous.gapped) return null
  return { receivedAt: previous.receivedAt, endedAt: previous.endedAt ?? at, gapped: false }
}

const timingOf = (launch: Tracked, at: string): Timing =>
  launch.endedAt === null
    ? { receivedAt: launch.receivedAt, observedAt: at }
    : { receivedAt: launch.receivedAt, endedAt: launch.endedAt }

export const createObservationStore = ({ now }: ObservationClock) => {
  const tracked = new Map<string, Map<string, Tracked>>()

  // A read that failed or gave no entries leaves a running launch's end unknown: it becomes history.
  const markGap = (agentId: string): void => {
    const launches = tracked.get(agentId)
    if (launches === undefined) return
    for (const launch of launches.values()) {
      if (launch.endedAt === null) launch.gapped = true
    }
  }

  const annotate = (agentId: string, entries: readonly TimelineEntry[]): readonly ObservedEntry[] => {
    const at = now().toISOString()
    const previous = tracked.get(agentId)
    const kept = new Map<string, Tracked>()
    const annotated = entries.map((entry) => {
      const reading = readingOf(entry)
      if (reading === null) return entry
      const launch = advanceOf(reading, previous?.get(reading.key), at)
      if (launch === null) return entry
      kept.set(reading.key, launch)
      return { ...entry, timing: timingOf(launch, at) }
    })
    tracked.delete(agentId)
    tracked.set(agentId, kept)
    if (tracked.size > MAX_TRACKED_AGENTS) {
      const oldest = tracked.keys().next().value as string
      tracked.delete(oldest)
    }
    return annotated
  }

  const read = async (
    agentId: string,
    timeline: Timeline,
    options?: TimelineRefetchOptions,
  ): Promise<{ readonly entries?: readonly TimelineEntry[] }> => {
    let payload: { readonly entries?: readonly TimelineEntry[] } | undefined
    try {
      payload = await timeline.refetch(options)
    } catch (error) {
      markGap(agentId)
      throw error
    }
    const entries = payload?.entries
    if (!Array.isArray(entries)) {
      markGap(agentId)
      return {}
    }
    return { entries: annotate(agentId, entries) }
  }

  const observing = (source: SnapshotAgentSource): SnapshotAgentSource => {
    const ref = source.ref
    if (ref === undefined) return source
    return {
      list: (options) => source.list(options),
      ref: (agentId: string) => {
        const handle = ref(agentId)
        return { timeline: { refetch: (options?: TimelineRefetchOptions) => read(agentId, handle.timeline, options) } }
      },
    }
  }

  return { observing }
}
