import type { ObservedEntry } from '@agent-flow/core/snapshot'
import type { SnapshotAgentSource, TimelineEntry, TimelineRefetchOptions } from './get-snapshot'

export type ObservationClock = { readonly now: () => Date }

export type PermissionEvent =
  | {
      readonly type: 'requested'
      readonly agentId: string
      readonly workspaceId: string | null
      readonly request: { readonly id: string; readonly name: string; readonly kind?: string; readonly input?: unknown }
    }
  | {
      readonly type: 'resolved'
      readonly agentId: string
      readonly workspaceId: string | null
      readonly requestId: string
      readonly resolution: { readonly behavior?: unknown; readonly message?: unknown }
    }

const MAX_TRACKED_AGENTS = 50
const MAX_PENDING_PERMISSIONS = 20
const MAX_RESOLVED_PERMISSIONS = 50

type Timing = NonNullable<ObservedEntry['timing']>

type Tracked = { readonly receivedAt: string; readonly endedAt: string | null; gapped: boolean }

type PendingPermission = { readonly name: string; readonly requestedAt: string }

type ResolvedPermission = {
  readonly name: string
  readonly outcome: 'allow' | 'deny'
  readonly requestedAt: string
  readonly resolvedAt: string
}

type PermissionRecord = {
  readonly pending: Map<string, PendingPermission>
  readonly resolved: ResolvedPermission[]
}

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

const outcomeOf = (behavior: unknown): 'allow' | 'deny' => (behavior === 'deny' ? 'deny' : 'allow')

export const createObservationStore = ({ now }: ObservationClock) => {
  const tracked = new Map<string, Map<string, Tracked>>()
  const permissions = new Map<string, PermissionRecord>()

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

  const permissionRecordOf = (agentId: string): PermissionRecord => {
    const existing = permissions.get(agentId)
    if (existing !== undefined) return existing
    const created: PermissionRecord = { pending: new Map(), resolved: [] }
    permissions.set(agentId, created)
    return created
  }

  const recordRequested = (
    event: Extract<PermissionEvent, { readonly type: 'requested' }>,
  ): void => {
    if (event.workspaceId === null || event.request.kind === 'question') return
    const record = permissionRecordOf(event.agentId)
    record.pending.set(event.request.id, { name: event.request.name, requestedAt: now().toISOString() })
    if (record.pending.size > MAX_PENDING_PERMISSIONS) {
      const oldest = record.pending.keys().next().value as string
      record.pending.delete(oldest)
    }
  }

  const recordResolved = (
    event: Extract<PermissionEvent, { readonly type: 'resolved' }>,
  ): void => {
    if (event.workspaceId === null) return
    const record = permissions.get(event.agentId)
    if (record === undefined) return
    const pending = record.pending.get(event.requestId)
    if (pending === undefined) return
    record.pending.delete(event.requestId)
    record.resolved.push({
      name: pending.name,
      outcome: outcomeOf(event.resolution.behavior),
      requestedAt: pending.requestedAt,
      resolvedAt: now().toISOString(),
    })
    if (record.resolved.length > MAX_RESOLVED_PERMISSIONS) record.resolved.shift()
  }

  const recordPermissionEvent = (event: PermissionEvent): void => {
    if (event.type === 'requested') recordRequested(event)
    else recordResolved(event)
  }

  const permissionEntriesOf = (agentId: string): readonly ObservedEntry[] =>
    (permissions.get(agentId)?.resolved ?? []).map((permission) => ({
      permission: { name: permission.name, outcome: permission.outcome },
      timing: { receivedAt: permission.requestedAt, endedAt: permission.resolvedAt },
    }))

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
    return { entries: [...annotate(agentId, entries), ...permissionEntriesOf(agentId)] }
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

  return { observing, recordPermissionEvent }
}
