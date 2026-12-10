import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import type { z } from 'zod'
import type { answerRequestRpc } from '../shared/answer-rpc.ts'

export type AnswerReply = z.output<typeof answerRequestRpc.output>

type AnswerFormProps = {
  requestId: string
  send: (requestId: string, answer: string) => Promise<AnswerReply>
  textColor: string
  accentColor: string
}

// The answer is sent exactly as typed: the daemon owns every rule on it.
export const AnswerForm = ({ requestId, send, textColor, accentColor }: AnswerFormProps) => {
  const [answer, setAnswer] = useState('')
  const [reply, setReply] = useState<AnswerReply | null>(null)
  return (
    <View>
      <TextInput
        testID={`answer-${requestId}`}
        accessibilityLabel="Answer"
        placeholder="Answer"
        value={answer}
        onChangeText={setAnswer}
        style={{ color: textColor }}
      />
      <Pressable testID={`send-${requestId}`} onPress={() => void send(requestId, answer).then(setReply)}>
        <Text style={{ color: accentColor }}>Send</Text>
      </Pressable>
      {/* `delivered` says the daemon handed a wake to the host, not that the agent read the answer. */}
      {reply?.kind === 'answered' ? (
        <Text style={{ color: textColor }}>{reply.delivered ? 'Answer sent.' : 'Answer saved. The agent was not woken.'}</Text>
      ) : null}
    </View>
  )
}
