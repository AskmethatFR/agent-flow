import { Text, View } from 'react-native'
import { attentionLabelOf } from '../shared/attention-label'
import { toDisplayText } from './display-text'
import { snapshotErrorLines } from './snapshot-error-line'
import type { ActiveIssuesState } from './use-active-issues'

type ActiveIssueStripProps = {
  state: ActiveIssuesState
  textColor: string
  errorColor: string
}

export const ActiveIssueStrip = ({ state, textColor, errorColor }: ActiveIssueStripProps) => {
  if (state.kind === 'loading') return <Text style={{ color: textColor }}>Loading active issues…</Text>
  if (state.kind === 'unreachable') return <Text style={{ color: errorColor }}>Active issues could not be loaded.</Text>
  if (state.reply.kind === 'refused') return <Text style={{ color: errorColor }}>Agent Flow cannot read this workspace.</Text>
  return (
    <View>
      {state.reply.scope === 'current-workspace-only' ? (
        <Text style={{ color: textColor }}>Current workspace only</Text>
      ) : null}
      {state.reply.scope === 'current-project' && state.reply.entries.length === 0 ? (
        <Text style={{ color: textColor }}>No active issues.</Text>
      ) : null}
      {state.reply.entries.map((entry) => (
        <View key={entry.workspaceId}>
          {entry.snapshot.issue === null && entry.label !== undefined ? (
            <Text style={{ color: textColor }}>{toDisplayText(entry.label)}</Text>
          ) : null}
          {entry.snapshot.issue === null ? null : (
            <Text style={{ color: textColor }}>{toDisplayText(entry.snapshot.issue)}</Text>
          )}
          {entry.snapshot.title === null ? null : (
            <Text style={{ color: textColor }}>{toDisplayText(entry.snapshot.title)}</Text>
          )}
          <Text style={{ color: textColor }}>{attentionLabelOf(entry.attention)}</Text>
          {snapshotErrorLines(entry.snapshot.errors).map((row) => (
            <Text key={row.key} style={{ color: errorColor }}>
              {row.line}
            </Text>
          ))}
        </View>
      ))}
      {state.reply.omittedActiveIssues === 0 ? null : (
        <Text style={{ color: textColor }}>{`Active issues not shown: ${state.reply.omittedActiveIssues}`}</Text>
      )}
    </View>
  )
}
