import { useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import type { z } from 'zod'
import type { answerRequestRpc } from '../shared/answer-rpc.ts'
import { toDisplayText } from './display-text.ts'
import { useThemeColors } from './theme-context'

export type AnswerReply = z.output<typeof answerRequestRpc.output>

type FormReply = AnswerReply | { readonly kind: 'unreachable' }
type Draft = { readonly answer: string; readonly reply: FormReply | null; readonly sending?: boolean }
type LastAnswer = { readonly requestId: string; readonly requestText: string; readonly reply: AnswerReply }

export type Answers = {
  draftOf: (requestId: string) => Draft
  change: (requestId: string, answer: string) => void
  submit: (requestId: string, requestText: string) => void
  last: LastAnswer | null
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

const EMPTY: Draft = { answer: '', reply: null }

// `delivered` says the daemon handed a wake to the host, not that the agent read the answer.
export const replyText = (reply: FormReply): string => {
  if (reply.kind === 'unreachable') return UNREACHABLE
  if (reply.kind === 'refused') return REFUSALS[reply.reason]
  return reply.delivered ? 'Answer sent.' : 'Answer saved. The agent was not woken.'
}

// The drafts, the replies and the send guard live above the queue, keyed by request id, so a poll that
// unmounts the queue (unreachable or refused) loses none of them; the panel keys this state by workspace.
// A non-blank answer is sent exactly as typed or as offered: the daemon owns every other rule on it.
// A press while a send waits, or once it is answered, never reaches the daemon; a refused or unreachable send
// unlocks Send for a retry. The guard is a ref, so a second press in the same tick sees the first one.
// `last` keeps the reply of the last answered send until the next press on Send.
export const useAnswers = (send: (requestId: string, answer: string) => Promise<AnswerReply>): Answers => {
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({})
  const [last, setLast] = useState<LastAnswer | null>(null)
  const locked = useRef(new Set<string>())
  const draftOf = (requestId: string) => drafts[requestId] ?? EMPTY
  const update = (requestId: string, change: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [requestId]: { ...(current[requestId] ?? EMPTY), ...change } }))
  const settle = (requestId: string, reply: FormReply) => {
    if (reply.kind !== 'answered') locked.current.delete(requestId)
    update(requestId, { reply, sending: false })
  }
  return {
    draftOf,
    change: (requestId, answer) => update(requestId, { answer }),
    submit: (requestId, requestText) => {
      const { answer } = draftOf(requestId)
      if (locked.current.has(requestId) || answer.trim() === '') return
      locked.current.add(requestId)
      // The last message goes while this send waits for its reply.
      update(requestId, { reply: null, sending: true })
      setLast(null)
      void send(requestId, answer).then(
        (reply) => {
          if (reply.kind === 'answered') setLast({ requestId, requestText, reply })
          settle(requestId, reply)
        },
        () => settle(requestId, { kind: 'unreachable' }),
      )
    },
    last,
  }
}

type AnswerFormProps = {
  requestId: string
  requestText: string
  options: readonly string[]
  answers: Answers
  textColor: string
  accentColor: string
}

const BUTTON = { minHeight: 44, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, justifyContent: 'center', alignSelf: 'flex-start' } as const
const FIELD = { minHeight: 44, padding: 12, borderRadius: 8, borderWidth: 1 } as const

// A Pressable style that dims while the press is held.
export const pressedStyle =
  <Style extends object>(style: Style) =>
  ({ pressed }: { pressed: boolean }) =>
    pressed ? { ...style, opacity: 0.6 } : style

// A tap on an option only fills the one answer field, so a typed answer replaces it and Send sends what the field holds.
export const AnswerForm = ({ requestId, requestText, options, answers, textColor, accentColor }: AnswerFormProps) => {
  const { answer, reply, sending } = answers.draftOf(requestId)
  const colors = useThemeColors()
  const button = { ...BUTTON, borderColor: colors.border }
  return (
    <View style={{ gap: 8 }}>
      {options.map((option, index) => (
        <Pressable
          // biome-ignore lint/suspicious/noArrayIndexKey: options are a fixed list per request and may repeat, so the index is the stable key
          key={index}
          accessibilityRole="button"
          accessibilityState={{ selected: answer === option }}
          onPress={() => answers.change(requestId, option)}
          style={pressedStyle(answer === option ? { ...button, borderColor: accentColor } : button)}
        >
          <Text style={{ color: textColor }}>{toDisplayText(option)}</Text>
        </Pressable>
      ))}
      <TextInput
        testID={`answer-${requestId}`}
        accessibilityLabel={`Answer to ${toDisplayText(requestText)}`}
        placeholder="Answer"
        placeholderTextColor={colors.foregroundMuted}
        value={answer}
        onChangeText={(text) => answers.change(requestId, text)}
        style={{ ...FIELD, color: textColor, borderColor: colors.border, backgroundColor: colors.surface0 }}
      />
      <Pressable
        testID={`send-${requestId}`}
        accessibilityRole="button"
        disabled={sending || reply?.kind === 'answered'}
        onPress={() => answers.submit(requestId, requestText)}
        style={pressedStyle({ ...button, borderColor: accentColor, backgroundColor: accentColor })}
      >
        <Text style={{ color: colors.accentForeground, fontWeight: '600' }}>{sending ? 'Sending…' : 'Send'}</Text>
      </Pressable>
      {reply === null ? null : <Text style={{ color: textColor }}>{replyText(reply)}</Text>}
    </View>
  )
}
