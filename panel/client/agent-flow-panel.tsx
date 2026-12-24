import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ScrollView, Text } from 'react-native'
import { useRpc } from '@getpaseo/plugin/client'
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { getActiveIssuesRpc } from '../shared/active-issues-rpc.ts'
import { getRunningAgentsRpc, selectAgentRpc } from '../shared/agent-selection-rpc.ts'
import { answerRequestRpc } from '../shared/answer-rpc.ts'
import { getSnapshotRpc } from '../shared/snapshot-rpc.ts'
import { ActiveIssueStrip } from './active-issue-strip'
import { AgentsCard } from './agents-card.tsx'
import { useAnswers } from './answer-form.tsx'
import type { AnswerReply, Answers } from './answer-form.tsx'
import { PlanRail } from './plan-rail.tsx'
import { QueueList } from './queue-list.tsx'
import { RunningAgentPicker } from './running-agent-picker'
import { ThemeColorsContext } from './theme-context'
import { useActiveIssues } from './use-active-issues'
import { useRunningAgentSelection } from './use-running-agent-selection'
import { useSnapshotPolling } from './use-snapshot-polling.ts'
import type { PanelState, SnapshotReply } from './use-snapshot-polling.ts'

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

// A compact panel with a summary puts it, and what waits on the operator, before navigation and agents.
const attentionFirst = (state: PanelState, compact: boolean): boolean =>
  compact && state.kind === 'reply' && state.reply.kind === 'snapshot' && state.reply.snapshot.summary !== undefined

// The main block keeps its slot, so it keeps its state when the extra block changes side.
const Beside = ({ extra, after, children }: { extra: ReactNode; after: boolean; children: ReactNode }) => (
  <>
    {after ? null : extra}
    {children}
    {after ? extra : null}
  </>
)

const Notice = ({ text, color }: { text: string; color: string }) => <Text style={{ color, fontSize: 14 }}>{text}</Text>

const RetryingBanner = ({ retrying, color }: { retrying: true | undefined; color: string }) =>
  retrying ? <Notice text={NOTICE.unreachable} color={color} /> : null

type SnapshotBodyProps = Pick<BodyProps, 'theme' | 'compact'> & {
  snapshot: Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
  answers: Answers
  agentsAfter: boolean
}

const SnapshotBody = ({ snapshot, answers, agentsAfter, theme, compact }: SnapshotBodyProps) => {
  const { issue, queue, pendingTotal, requestsUnreadable, agents } = snapshot
  // A plan-less workspace with nothing to decide drops the To decide card rather than say so.
  const nothingToShow = issue === null && queue.length === 0 && answers.last === null && !requestsUnreadable
  const agentsCard = agents === undefined ? null : <AgentsCard agents={agents} />
  // Compact: Agents sit above the plan rail, whose snapshot errors close the panel, unless attention comes first.
  // Wide: the rail draws them under To decide.
  return (
    <Beside extra={compact ? agentsCard : null} after={agentsAfter}>
      <PlanRail
        snapshot={snapshot}
        agentsCard={compact ? null : agentsCard}
        toDecide={
          nothingToShow ? null : (
            <QueueList
              queue={queue}
              omittedRequests={snapshot.omittedRequests}
              pendingTotal={pendingTotal}
              requestsUnreadable={requestsUnreadable}
              answers={answers}
              textColor={theme.colors.foreground}
              accentColor={theme.colors.accent}
            />
          )
        }
        compact={compact}
        textColor={theme.colors.foreground}
        errorColor={theme.colors.statusDanger}
        accentColor={theme.colors.accent}
      />
    </Beside>
  )
}

// The answers live here, above the poll states, so a failed poll keeps them; the panel keys Body by workspace.
const Body = ({ state, send, theme, compact }: BodyProps) => {
  const answers = useAnswers(send)
  if (state.kind === 'reply' && state.reply.kind === 'snapshot') {
    return (
      <>
        <RetryingBanner retrying={state.retrying} color={theme.colors.foregroundMuted} />
        <SnapshotBody
          snapshot={state.reply.snapshot}
          answers={answers}
          agentsAfter={attentionFirst(state, compact)}
          theme={theme}
          compact={compact}
        />
      </>
    )
  }
  const notice = state.kind === 'reply' ? 'refused' : state.kind
  return <Notice text={NOTICE[notice]} color={theme.colors.foregroundMuted} />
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
  const navigation = (
    <>
      <RunningAgentPicker
        choices={runningAgents.choices}
        selected={runningAgents.selected}
        refused={runningAgents.refused}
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
        refusalShown={state.kind === 'reply' && state.reply.kind === 'refused'}
        onOpen={setOpenedWorkspaceId}
      />
    </>
  )
  return (
    <ThemeColorsContext.Provider value={theme.colors}>
      <ScrollView
        testID="panel-scroll"
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
        contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 20, maxWidth: 1360, width: '100%', alignSelf: 'center' }}
      >
        <Beside extra={navigation} after={attentionFirst(state, layout.compact)}>
          <Body key={detailWorkspaceId} state={state} send={send} theme={theme} compact={layout.compact} />
        </Beside>
      </ScrollView>
    </ThemeColorsContext.Provider>
  )
}
