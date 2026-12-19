import { ScrollView, Text } from 'react-native'
import { useRpc } from '@getpaseo/plugin/client'
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'
import { answerRequestRpc } from '../shared/answer-rpc.ts'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'
import { ActiveIssueStrip } from './active-issue-strip'
import { useAnswers } from './answer-form.tsx'
import type { AnswerReply } from './answer-form.tsx'
import { PlanRail } from './plan-rail.tsx'
import { QueueList } from './queue-list.tsx'
import { useActiveIssues } from './use-active-issues'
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

// The answers live here, above the poll states, so a failed poll keeps them; the panel keys Body by workspace.
const Body = ({ state, send, theme }: BodyProps) => {
  const answers = useAnswers(send)
  if (state.kind === 'reply' && state.reply.kind === 'snapshot') {
    return (
      <>
        <QueueList
          queue={state.reply.snapshot.queue}
          omittedRequests={state.reply.snapshot.omittedRequests}
          requestsUnreadable={state.reply.snapshot.requestsUnreadable}
          answers={answers}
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
  const getActiveIssues = useRpc(getActiveIssuesRpc)
  const activeIssues = useActiveIssues(getActiveIssues, workspaceId)
  const answerRequest = useRpc(answerRequestRpc)
  const send = (requestId: string, answer: string) => answerRequest({ workspaceId, requestId, answer })
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24 }}
    >
      <ActiveIssueStrip
        state={activeIssues}
        textColor={theme.colors.foreground}
        errorColor={theme.colors.statusDanger}
      />
      <Body key={workspaceId} state={state} send={send} theme={theme} />
    </ScrollView>
  )
}
