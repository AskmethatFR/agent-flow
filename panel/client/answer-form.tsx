import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import type { z } from 'zod'
import type { answerRequestRpc } from '../shared/answer-rpc.ts'
import { toDisplayText } from './display-text.ts'

export type AnswerReply = z.output<typeof answerRequestRpc.output>

type AnswerFormProps = {
  requestId: string
  options: readonly string[]
  send: (requestId: string, answer: string) => Promise<AnswerReply>
  textColor: string
  accentColor: string
}

// The answer is sent exactly as typed or as offered: the daemon owns every rule on it.
// A tap on an option only fills the one answer field, so a typed answer replaces it and Send sends what the field holds.
export const AnswerForm = ({ requestId, options, send, textColor, accentColor }: AnswerFormProps) => {
  const [answer, setAnswer] = useState('')
  const [reply, setReply] = useState<AnswerReply | null>(null)
  return (
    <View>
      {options.map((option, index) => (
        <Pressable key={index} onPress={() => setAnswer(option)}>
          <Text style={{ color: accentColor }}>{toDisplayText(option)}</Text>
        </Pressable>
      ))}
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
