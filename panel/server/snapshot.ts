import type { PluginServerContext } from '@getpaseo/plugin/server'
import { getSnapshot, recordPermissionEvent } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'

export const registerSnapshot = (server: PluginServerContext): (() => void) => {
  const disposeRequested = server.on('agent.permission_requested', ({ agent, request }) => {
    recordPermissionEvent({ type: 'requested', agentId: agent.id, workspaceId: agent.workspaceId, request })
  })
  const disposeResolved = server.on('agent.permission_resolved', ({ agent, requestId, resolution }) => {
    recordPermissionEvent({ type: 'resolved', agentId: agent.id, workspaceId: agent.workspaceId, requestId, resolution })
  })
  server.handle(getSnapshotRpc, (input, context) =>
    getSnapshot(input, context.paseo.workspaces, context.paseo.agents),
  )
  return () => {
    disposeRequested()
    disposeResolved()
  }
}
