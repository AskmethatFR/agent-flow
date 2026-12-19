import type { PluginServerContext } from '@getpaseo/plugin/server'
import { listRunningAgents, selectAgent } from '@agent-flow/daemon/agent-selection'
import { getRunningAgentsRpc, selectAgentRpc } from '../shared/agent-selection-rpc.ts'

export const registerAgentSelection = (server: PluginServerContext): void => {
  server.handle(getRunningAgentsRpc, (input, context) =>
    listRunningAgents(input, context.paseo.workspaces, context.paseo.agents),
  )
  server.handle(selectAgentRpc, (input, context) =>
    selectAgent(input, context.paseo.workspaces, context.paseo.agents),
  )
}
