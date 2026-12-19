import { useEffect, useState } from 'react'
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

  useEffect(() => {
    setState({ kind: 'loading' })
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = () => {
      void getActiveIssues({ workspaceId })
        .then(
          (reply): ActiveIssuesState => ({ kind: 'reply', reply }),
          (): ActiveIssuesState => ({ kind: 'unreachable' }),
        )
        .then((next) => {
          if (active) {
            setState(next)
            timer = setTimeout(poll, SNAPSHOT_POLL_INTERVAL_MS)
          }
        })
    }
    poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [getActiveIssues, workspaceId])

  return state
}
