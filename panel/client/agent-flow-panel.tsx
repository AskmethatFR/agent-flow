import { ScrollView, Text } from 'react-native'
import { useRpc } from '@getpaseo/plugin/client'
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { answerRequestRpc } from '../shared/answer-rpc.ts'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'
import type { AnswerReply } from './answer-form.tsx'
import { PlanRail } from './plan-rail.tsx'
import { QueueList } from './queue-list.tsx'
import { useSnapshotPolling } from './use-snapshot-polling.ts'
import type { PanelState } from './use-snapshot-polling.ts'

const NOTICE: Record<'loading' | 'refused' | 'unreachable', string> = {
  loading: 'Loading the plan…',
  refused: 'Agent Flow cannot read this workspace.',
  unreachable: 'The Agent Flow server did not answer. Retrying.',
}

type BodyProps = {
  state: PanelState
  send: (requestId: string, answer: string) => Promise<AnswerReply>
  theme: PluginWorkspacePanelProps['theme']
}

const Body = ({ state, send, theme }: BodyProps) => {
  if (state.kind === 'reply' && state.reply.kind === 'snapshot') {
    return (
      <>
        <QueueList
          queue={state.reply.snapshot.queue}
          omittedRequests={state.reply.snapshot.omittedRequests}
          requestsUnreadable={state.reply.snapshot.requestsUnreadable}
          send={send}
          textColor={theme.colors.foreground}
          accentColor={theme.colors.accent}
        />
        <PlanRail
          snapshot={state.reply.snapshot}
          textColor={theme.colors.foreground}
          errorColor={theme.colors.statusDanger}
          accentColor={theme.colors.accent}
        />
      </>
    )
  }
  const notice = state.kind === 'reply' ? 'refused' : state.kind
  return <Text style={{ color: theme.colors.foregroundMuted }}>{NOTICE[notice]}</Text>
}

export const AgentFlowPanel = ({ workspaceId, theme, layout }: PluginWorkspacePanelProps) => {
  const getSnapshot = useRpc(getSnapshotRpc)
  const state = useSnapshotPolling(getSnapshot, workspaceId)
  const answerRequest = useRpc(answerRequestRpc)
  const send = (requestId: string, answer: string) => answerRequest({ workspaceId, requestId, answer })
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24 }}
    >
      <Body state={state} send={send} theme={theme} />
    </ScrollView>
  )
}
