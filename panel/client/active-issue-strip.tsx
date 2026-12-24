import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { ViewStyle } from 'react-native'
import { attentionLabelOf } from '../shared/attention-label'
import { toDisplayText } from './display-text'
import { snapshotErrorLines } from './snapshot-error-line'
import { cardStyle, useThemeColors } from './theme-context'
import type { ActiveIssuesState } from './use-active-issues'

type ActiveIssueStripProps = {
  state: ActiveIssuesState
  textColor: string
  errorColor: string
  compact: boolean
  // The panel body already says the workspace cannot be read, so the strip does not say it again.
  refusalShown?: boolean
  onOpen?: (workspaceId: string) => void
}

type Entry = Extract<Extract<ActiveIssuesState, { kind: 'reply' }>['reply'], { kind: 'active-issues' }>['entries'][number]

type IssueCardProps = Omit<ActiveIssueStripProps, 'state'> & { entry: Entry }

type CardFrameProps = Pick<IssueCardProps, 'entry' | 'onOpen'> & { style: ViewStyle; children: ReactNode }

// Only a waiting card opens, and only the workspace the host's own reply names.
const CardFrame = ({ entry, onOpen, style, children }: CardFrameProps) => {
  if (entry.attention !== 'waiting_on_you' || onOpen === undefined) return <View style={style}>{children}</View>
  return (
    <Pressable accessibilityRole="button" onPress={() => onOpen(entry.workspaceId)} style={{ ...style, minHeight: 44 }}>
      {children}
    </Pressable>
  )
}

const IssueCard = ({ entry, compact, textColor, errorColor, onOpen }: IssueCardProps) => {
  const card = { ...cardStyle(useThemeColors()), borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, gap: 4 }
  const style = compact ? card : { ...card, flex: 1, minWidth: 260 }
  const content = (
    <>
      {entry.snapshot.issue === null && entry.label !== undefined ? (
        <Text style={{ color: textColor }}>{toDisplayText(entry.label)}</Text>
      ) : null}
      {entry.snapshot.issue === null ? null : (
        <Text style={{ color: textColor }}>{toDisplayText(entry.snapshot.issue)}</Text>
      )}
      {entry.snapshot.title === null ? null : (
        <Text style={{ color: textColor }}>{toDisplayText(entry.snapshot.title)}</Text>
      )}
      {entry.snapshot.stepPosition === undefined ? null : (
        <Text style={{ color: textColor }}>{toDisplayText(entry.snapshot.stepPosition)}</Text>
      )}
      <Text style={{ color: textColor }}>{attentionLabelOf(entry.attention)}</Text>
      {snapshotErrorLines(entry.snapshot.errors).map((row) => (
        <Text key={row.key} style={{ color: errorColor }}>
          {row.line}
        </Text>
      ))}
    </>
  )
  return (
    <CardFrame entry={entry} onOpen={onOpen} style={style}>
      {content}
    </CardFrame>
  )
}

// Wide lays the issues out as cards side by side, wrapping; compact keeps one row each.
const IssueCards = ({ entries, ...card }: Omit<IssueCardProps, 'entry'> & { entries: readonly Entry[] }) => (
  <View testID="active-issues" style={card.compact ? undefined : { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
    {entries.map((entry) => (
      <IssueCard key={entry.workspaceId} entry={entry} {...card} />
    ))}
  </View>
)

const Refusal = ({ shown, color }: { shown: boolean | undefined; color: string }) =>
  shown ? null : <Text style={{ color }}>Agent Flow cannot read this workspace.</Text>

export const ActiveIssueStrip =({ state, textColor, errorColor, compact, refusalShown, onOpen }: ActiveIssueStripProps) => {
  const { foregroundMuted } = useThemeColors()
  if (state.kind === 'loading') return <Text style={{ color: textColor, fontSize: 13 }}>Loading active issues…</Text>
  if (state.kind === 'unreachable') return <Text style={{ color: errorColor }}>Active issues could not be loaded.</Text>
  if (state.reply.kind === 'refused') return <Refusal shown={refusalShown} color={errorColor} />
  return (
    <View>
      {state.reply.scope === 'current-workspace-only' ? (
        <Text style={{ color: textColor }}>Current workspace only</Text>
      ) : null}
      {state.reply.scope === 'current-project' && state.reply.entries.length === 0 ? (
        <Text style={{ color: foregroundMuted, fontSize: 13 }}>No active issues.</Text>
      ) : null}
      <IssueCards
        entries={state.reply.entries}
        compact={compact}
        textColor={textColor}
        errorColor={errorColor}
        onOpen={onOpen}
      />
      {state.reply.omittedActiveIssues === 0 ? null : (
        <Text style={{ color: textColor }}>{`Active issues not shown: ${state.reply.omittedActiveIssues}`}</Text>
      )}
    </View>
  )
}
