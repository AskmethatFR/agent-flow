import type { PluginServerContext } from '@getpaseo/plugin/server'
import { getActiveIssues } from '@agent-flow/daemon/active-issues'
import { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'

export const registerActiveIssues = (server: PluginServerContext): void => {
  server.handle(getActiveIssuesRpc, (input, context) =>
    getActiveIssues(input, context.paseo.workspaces, context.paseo.agents),
  )
}
