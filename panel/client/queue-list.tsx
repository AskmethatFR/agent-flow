import { Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']

type QueueListProps = { queue: Snapshot['queue']; omittedRequests: number; textColor: string }

// The snapshot already orders the queue, caps it and computes the waiting label: print them as given.
export const QueueList = ({ queue, omittedRequests, textColor }: QueueListProps) => (
  <View>
    <Text style={{ color: textColor }}>To decide</Text>
    {queue.length === 0 ? <Text style={{ color: textColor }}>Nothing to decide.</Text> : null}
    {queue.map(({ id, text, type, step, waitingTime }) => (
      <View key={id}>
        <Text style={{ color: textColor }}>{toDisplayText(text)}</Text>
        <Text style={{ color: textColor }}>{`Type: ${toDisplayText(type)}`}</Text>
        <Text style={{ color: textColor }}>{`Step: ${toDisplayText(step)}`}</Text>
        {waitingTime === null ? null : <Text style={{ color: textColor }}>{toDisplayText(waitingTime.label)}</Text>}
      </View>
    ))}
    {omittedRequests === 0 ? null : <Text style={{ color: textColor }}>{`Requests not shown: ${omittedRequests}`}</Text>}
  </View>
)
