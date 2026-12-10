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

type Refusal = Extract<AnswerReply, { kind: 'refused' }>['reason']

// One fixed message per refusal reason.
const REFUSALS: Record<Refusal, string> = {
  'invalid-answer': 'The answer must be one line of text, at most 65536 characters.',
  'unknown-worktree': 'Agent Flow cannot read this workspace.',
  'cannot-write': 'The answer could not be saved. Try again later.',
  'already-answered': 'This request has already been answered.',
}

const UNREACHABLE = 'The Agent Flow server did not answer. Try again.'

// The answer is sent exactly as typed or as offered: the daemon owns every rule on it.
// A tap on an option only fills the one answer field, so a typed answer replaces it and Send sends what the field holds.
// A refused or unreachable send leaves the field as it is, and Send usable for a retry.
// A press while a send waits, or once it is answered, never reaches the daemon.
export const AnswerForm = ({ requestId, options, send, textColor, accentColor }: AnswerFormProps) => {
  const [answer, setAnswer] = useState('')
  const [reply, setReply] = useState<AnswerReply | { readonly kind: 'unreachable' } | null>(null)
  const [pending, setPending] = useState(false)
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
      <Pressable
        testID={`send-${requestId}`}
        onPress={() => {
          if (pending || reply?.kind === 'answered') return
          // The last message goes while this send waits for its reply.
          setReply(null)
          setPending(true)
          void send(requestId, answer)
            .then(setReply, () => setReply({ kind: 'unreachable' }))
            .finally(() => setPending(false))
        }}
      >
        <Text style={{ color: accentColor }}>Send</Text>
      </Pressable>
      {/* `delivered` says the daemon handed a wake to the host, not that the agent read the answer. */}
      {reply?.kind === 'unreachable' ? <Text style={{ color: textColor }}>{UNREACHABLE}</Text> : null}
      {reply?.kind === 'refused' ? <Text style={{ color: textColor }}>{REFUSALS[reply.reason]}</Text> : null}
      {reply?.kind === 'answered' ? (
        <Text style={{ color: textColor }}>{reply.delivered ? 'Answer sent.' : 'Answer saved. The agent was not woken.'}</Text>
      ) : null}
    </View>
  )
}
