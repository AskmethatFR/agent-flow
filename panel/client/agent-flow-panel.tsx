import { useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useRpc } from '@getpaseo/plugin/client'
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'
import { getRunningAgentsRpc, selectAgentRpc } from '../shared/agent-selection-rpc.ts'
import { answerRequestRpc } from '../shared/answer-rpc.ts'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'
import { ActiveIssueStrip } from './active-issue-strip'
import { useAnswers } from './answer-form.tsx'
import type { AnswerReply } from './answer-form.tsx'
import { PlanRail } from './plan-rail.tsx'
import { QueueList } from './queue-list.tsx'
import { RunningAgentPicker } from './running-agent-picker'
import { useActiveIssues } from './use-active-issues'
import { useRunningAgentSelection } from './use-running-agent-selection'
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
  compact: boolean
}

// The answers live here, above the poll states, so a failed poll keeps them; the panel keys Body by workspace.
const Body = ({ state, send, theme, compact }: BodyProps) => {
  const answers = useAnswers(send)
  if (state.kind === 'reply' && state.reply.kind === 'snapshot') {
    // Wide puts To decide in a side column on the right; row-reverse keeps it first in reading order, as on compact.
    return (
      <View testID="panel-columns" style={compact ? undefined : { flexDirection: 'row-reverse', gap: 24 }}>
        <View testID="to-decide" style={compact ? undefined : { flex: 1 }}>
          <QueueList
            queue={state.reply.snapshot.queue}
            omittedRequests={state.reply.snapshot.omittedRequests}
            requestsUnreadable={state.reply.snapshot.requestsUnreadable}
            answers={answers}
            textColor={theme.colors.foreground}
            accentColor={theme.colors.accent}
          />
        </View>
        <View style={compact ? undefined : { flex: 2 }}>
          <PlanRail
            snapshot={state.reply.snapshot}
            compact={compact}
            textColor={theme.colors.foreground}
            errorColor={theme.colors.statusDanger}
            accentColor={theme.colors.accent}
          />
        </View>
      </View>
    )
  }
  const notice = state.kind === 'reply' ? 'refused' : state.kind
  return <Text style={{ color: theme.colors.foregroundMuted }}>{NOTICE[notice]}</Text>
}

export const AgentFlowPanel = ({ workspaceId, theme, layout }: PluginWorkspacePanelProps) => {
  const [openedWorkspaceId, setOpenedWorkspaceId] = useState<string | null>(null)
  useEffect(() => {
    setOpenedWorkspaceId(null)
  }, [workspaceId])
  const getSnapshot = useRpc(getSnapshotRpc)
  const detailWorkspaceId = openedWorkspaceId ?? workspaceId
  const state = useSnapshotPolling(getSnapshot, detailWorkspaceId)
  const getActiveIssues = useRpc(getActiveIssuesRpc)
  const activeIssues = useActiveIssues(getActiveIssues, workspaceId)
  const getRunningAgents = useRpc(getRunningAgentsRpc)
  const selectRunningAgent = useRpc(selectAgentRpc)
  const runningAgents = useRunningAgentSelection(getRunningAgents, selectRunningAgent, workspaceId)
  const answerRequest = useRpc(answerRequestRpc)
  const send = (requestId: string, answer: string) => answerRequest({ workspaceId: detailWorkspaceId, requestId, answer })
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24 }}
    >
      <RunningAgentPicker
        choices={runningAgents.choices}
        selected={runningAgents.selected}
        onChoose={(chosenWorkspaceId) => {
          void runningAgents.choose(chosenWorkspaceId).then((accepted) => {
            if (accepted) setOpenedWorkspaceId(null)
          })
        }}
        onOpen={setOpenedWorkspaceId}
        onClear={() => {
          runningAgents.clear()
          setOpenedWorkspaceId(null)
        }}
        textColor={theme.colors.foreground}
        accentColor={theme.colors.accent}
      />
      <ActiveIssueStrip
        state={activeIssues}
        textColor={theme.colors.foreground}
        errorColor={theme.colors.statusDanger}
        compact={layout.compact}
      />
      <Body key={detailWorkspaceId} state={state} send={send} theme={theme} compact={layout.compact} />
    </ScrollView>
  )
}
