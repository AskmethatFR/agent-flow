import type { PluginServerContext } from '@getpaseo/plugin/server'
import { answerRequest } from '@agent-flow/daemon/answer'
import { answerRequestRpc } from '../shared/answer-rpc.ts'

export const registerAnswer = (server: PluginServerContext): void => {
  server.handle(answerRequestRpc, (input, context) =>
    answerRequest(input, context.paseo.workspaces, context.paseo.agents),
  )
}
