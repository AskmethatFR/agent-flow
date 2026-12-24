import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { AnswerForm, replyText } from './answer-form'
import type { Answers } from './answer-form'
import { toDisplayText } from './display-text.ts'
import { ExpandableText } from './expandable-text'
import { pillStyle, useThemeColors } from './theme-context'
import type { ThemeColors } from './theme-context'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']

type QueueListProps = {
  queue: Snapshot['queue']
  omittedRequests: number
  pendingTotal?: number
  requestsUnreadable: boolean
  answers: Answers
  textColor: string
  accentColor: string
}

// A drift item is computed by core, not raised by an agent: its row says so.
const ORIGIN_LABELS: Record<Snapshot['queue'][number]['origin'], string> = { request: 'Request', detected: 'Detected' }

const KIND_LABELS: ReadonlyMap<string, string> = new Map([
  ['question', 'Question'],
  ['out_of_spec', 'Out of spec'],
  ['out_of_scope', 'Out of scope'],
  ['added_step', 'Added step'],
])

const cardLineOf = ({
  type,
  role,
  step,
  stepTitle,
}: Pick<Snapshot['queue'][number], 'type' | 'role' | 'step' | 'stepTitle'>): string => {
  const kind = toDisplayText(KIND_LABELS.get(type) ?? type)
  const roleText = toDisplayText(role)
  const stepText = step === null ? 'Issue-level' : toDisplayText(stepTitle ?? step)
  return [kind, roleText, stepText].filter((part) => part.length > 0).join(' · ')
}

// The snapshot already orders the queue, caps it and computes the waiting label: print them as given.
// The Blocking marker is text as well as colour, so a reader and a test see it without the colour.
// "Requests cannot be read" shows whenever the snapshot says so, never from its error rows: drift items can
// still be listed then, and must not hide that the agent's requests are not.
// The last answered reply shows under its request while it is listed, then after the rows once it has left.
const requestCardStyle = (blocking: boolean | undefined, colors: ThemeColors) => ({
  backgroundColor: colors.surface0,
  borderWidth: 1,
  borderColor: blocking === true ? colors.statusWarning : colors.border,
  borderRadius: 10,
  padding: 12,
  gap: 4,
})

const RequestCard = ({ blocking, children }: { blocking: boolean | undefined; children: ReactNode }) => (
  <View style={requestCardStyle(blocking, useThemeColors())}>{children}</View>
)

const WaitingTime = ({
  waitingTime,
  longWait,
  textColor,
}: {
  waitingTime: NonNullable<Snapshot['queue'][number]['waitingTime']>
  longWait: boolean | undefined
  textColor: string
}) => {
  const colors = useThemeColors()
  return (
    <Text style={{ color: longWait === true ? colors.statusWarning : textColor, fontSize: 13, fontWeight: '600' }}>
      {toDisplayText(waitingTime.label)}
    </Text>
  )
}

const QueueBadge = ({ pendingTotal }: { pendingTotal: number }) => {
  const colors = useThemeColors()
  return (
    <Text
      style={{
        ...pillStyle,
        paddingHorizontal: 10,
        paddingVertical: 2,
        fontSize: 13,
        backgroundColor: pendingTotal === 0 ? colors.border : colors.statusWarning,
        color: pendingTotal === 0 ? colors.foregroundMuted : colors.surface0,
      }}
    >
      {`${pendingTotal} pending`}
    </Text>
  )
}

const BlockingPill = () => {
  const colors = useThemeColors()
  return <Text style={{ ...pillStyle, color: colors.surface0, backgroundColor: colors.statusWarning }}>Blocking</Text>
}

// PlanRail lays out the To decide card, so it says whether that card is compact.
export const CompactQueueContext = createContext(false)

// Compact stacks the heading's parts: a phone shows nothing side by side (panel-mobile-display S1).
const QueueHeading = ({ queue, pendingTotal, textColor }: Pick<QueueListProps, 'queue' | 'pendingTotal' | 'textColor'>) => (
  <View
    testID="to-decide-heading"
    style={useContext(CompactQueueContext) ? { gap: 8 } : { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
  >
    <Text accessibilityRole="header" style={{ color: textColor, fontSize: 16, fontWeight: '600' }}>
      To decide
    </Text>
    {pendingTotal === undefined ? null : <QueueBadge pendingTotal={pendingTotal} />}
    {/* shortcut: a blocking request past the snapshot's cap of 50 is not marked, have core flag it if that shows. */}
    {queue.some(({ blocking }) => blocking === true) ? <BlockingPill /> : null}
  </View>
)

export const QueueList = ({
  queue,
  omittedRequests,
  pendingTotal,
  requestsUnreadable,
  answers,
  textColor,
  accentColor,
}: QueueListProps) => (
  <View style={{ gap: 12 }}>
    <QueueHeading queue={queue} pendingTotal={pendingTotal} textColor={textColor} />
    {requestsUnreadable ? <Text style={{ color: textColor, fontSize: 14 }}>Requests cannot be read</Text> : null}
    {queue.length === 0 && !requestsUnreadable ? <Text style={{ color: textColor, fontSize: 14 }}>Nothing to decide.</Text> : null}
    {queue.map(({ id, text, type, role, step, stepTitle, options, waitingTime, longWait, blocking, origin }) => (
      <RequestCard key={id} blocking={blocking}>
        <ExpandableText prefix={`${ORIGIN_LABELS[origin]}: `} text={text} style={{ color: textColor, fontSize: 14, fontWeight: '500' }} />
        <Text style={{ color: textColor, fontSize: 12 }}>{cardLineOf({ type, role, step, stepTitle })}</Text>
        {waitingTime === null ? null : <WaitingTime waitingTime={waitingTime} longWait={longWait} textColor={textColor} />}
        {blocking === true ? <BlockingPill /> : null}
        <AnswerForm
          requestId={id}
          requestText={text}
          options={options}
          answers={answers}
          textColor={textColor}
          accentColor={accentColor}
        />
      </RequestCard>
    ))}
    {
      // Stryker disable next-line OptionalChaining: equivalent, answers.last is not null past the || guard; TypeScript needs ?. in the callback
      answers.last === null || queue.some(({ id }) => id === answers.last?.requestId) ? null : (
      <>
        <Text style={{ color: textColor }}>{`Last answer to: ${toDisplayText(answers.last.requestText)}`}</Text>
        <Text style={{ color: textColor }}>{replyText(answers.last.reply)}</Text>
      </>
    )}
    {omittedRequests === 0 ? null : <Text style={{ color: textColor }}>{`Requests not shown: ${omittedRequests}`}</Text>}
  </View>
)
