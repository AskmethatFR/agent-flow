import * as fs from 'node:fs'
import { createListRunningAgents, createSelectAgent } from './select-agent'

export type { AgentSelectionDeps, AgentSelectionRefusal, RunningAgentsReply, SelectAgentReply } from './select-agent'
export { createListRunningAgents, createSelectAgent }

const deps = { io: fs }

export const listRunningAgents = createListRunningAgents(deps)
export const selectAgent = createSelectAgent(deps)
