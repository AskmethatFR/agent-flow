import type { PluginServerContext } from '@getpaseo/plugin/server'
import { registerActiveIssues } from './server/active-issues.ts'
import { registerAgentSelection } from './server/agent-selection.ts'
import { registerAnswer } from './server/answer.ts'
import { registerSnapshot } from './server/snapshot.ts'

export default function contribute(server: PluginServerContext): () => void {
  const disposeSnapshot = registerSnapshot(server)
  registerAnswer(server)
  registerActiveIssues(server)
  registerAgentSelection(server)
  return disposeSnapshot
}
