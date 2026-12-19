import { useEffect, useState } from 'react'
import type { z } from 'zod'
import type { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'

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
    void getActiveIssues({ workspaceId }).then(
      (reply) => {
        if (active) setState({ kind: 'reply', reply })
      },
      () => {
        if (active) setState({ kind: 'unreachable' })
      },
    )
    return () => {
      active = false
    }
  }, [getActiveIssues, workspaceId])

  return state
}
