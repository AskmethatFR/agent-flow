import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '@getpaseo/plugin/client'
import type { z } from 'zod'
import type { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'
import { SNAPSHOT_POLL_INTERVAL_MS } from './use-snapshot-polling.ts'

export type ActiveIssuesReply = z.output<typeof getActiveIssuesRpc.output>

export type ActiveIssuesState =
  | { kind: 'loading' }
  | { kind: 'reply'; reply: ActiveIssuesReply }
  | { kind: 'unreachable' }

export const useActiveIssues = (
  getActiveIssues: (input: { workspaceId: string }) => Promise<ActiveIssuesReply>,
  workspaceId: string,
): ActiveIssuesState => {
  const [state, setState] = useState<ActiveIssuesState>({ kind: 'loading' })
  const workspace = useWorkspace(workspaceId, (current) => current)
  const wakeRef = useRef<() => void>(() => {})
  const previousWorkspaceRef = useRef(workspace)

  useEffect(() => {
    const previous = previousWorkspaceRef.current
    previousWorkspaceRef.current = workspace
    if (previous === workspace || previous?.id !== workspace?.id) return
    wakeRef.current()
  }, [workspace])

  useEffect(() => {
    setState({ kind: 'loading' })
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    let expired = false
    let pendingPush = false
    const poll = () => {
      if (inFlight) return
      inFlight = true
      void getActiveIssues({ workspaceId })
        .then(
          (reply): ActiveIssuesState => ({ kind: 'reply', reply }),
          (): ActiveIssuesState => ({ kind: 'unreachable' }),
        )
        .then((next) => {
          if (!active) return
          inFlight = false
          setState(next)
          expired =
            next.kind === 'reply' &&
            next.reply.kind === 'active-issues' &&
            next.reply.attentionRefresh === 'push'
          if (pendingPush) {
            pendingPush = false
            poll()
            return
          }
          if (!expired) timer = setTimeout(poll, SNAPSHOT_POLL_INTERVAL_MS)
        })
    }
    wakeRef.current = () => {
      if (!expired) return
      if (inFlight) {
        pendingPush = true
        return
      }
      poll()
    }
    poll()
    return () => {
      active = false
      clearTimeout(timer)
      wakeRef.current = () => {}
    }
  }, [getActiveIssues, workspaceId])

  return state
}
