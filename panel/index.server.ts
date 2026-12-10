import type { PluginServerContext } from '@getpaseo/plugin/server'
import { registerAnswer } from './server/answer.ts'
import { registerSnapshot } from './server/snapshot.ts'

export default function contribute(server: PluginServerContext): () => void {
  registerSnapshot(server)
  registerAnswer(server)
  return () => {}
}
