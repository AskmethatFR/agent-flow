import { Text, View } from 'react-native'
import { AnswerForm, replyText } from './answer-form.tsx'
import type { Answers } from './answer-form.tsx'
import { toDisplayText } from './display-text.ts'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']

type QueueListProps = {
  queue: Snapshot['queue']
  omittedRequests: number
  requestsUnreadable: boolean
  answers: Answers
  textColor: string
  accentColor: string
}

// A drift item is computed by core, not raised by an agent: its row says so.
const ORIGIN_LABELS: Record<Snapshot['queue'][number]['origin'], string> = { request: 'Request', detected: 'Detected' }

// The snapshot already orders the queue, caps it and computes the waiting label: print them as given.
// The Blocking marker is text as well as colour, so a reader and a test see it without the colour.
// "Requests cannot be read" shows whenever the snapshot says so, never from its error rows: drift items can
// still be listed then, and must not hide that the agent's requests are not.
// The last answered reply shows under its request while it is listed, then after the rows once it has left.
export const QueueList = ({ queue, omittedRequests, requestsUnreadable, answers, textColor, accentColor }: QueueListProps) => (
  <View>
    <Text accessibilityRole="header" style={{ color: textColor }}>
      To decide
    </Text>
    {requestsUnreadable ? <Text style={{ color: textColor }}>Requests cannot be read</Text> : null}
    {queue.length === 0 && !requestsUnreadable ? <Text style={{ color: textColor }}>Nothing to decide.</Text> : null}
    {queue.map(({ id, text, type, step, options, waitingTime, blocking, origin }) => (
      <View key={id}>
        <Text style={{ color: textColor }}>{`${ORIGIN_LABELS[origin]}: ${toDisplayText(text)}`}</Text>
        <Text style={{ color: textColor }}>{`Type: ${toDisplayText(type)}`}</Text>
        <Text style={{ color: textColor }}>{`Step: ${step === null ? 'Issue-level' : toDisplayText(step)}`}</Text>
        {waitingTime === null ? null : <Text style={{ color: textColor }}>{toDisplayText(waitingTime.label)}</Text>}
        {blocking === true ? <Text style={{ color: accentColor }}>Blocking</Text> : null}
        <AnswerForm
          requestId={id}
          requestText={text}
          options={options}
          answers={answers}
          textColor={textColor}
          accentColor={accentColor}
        />
      </View>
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
