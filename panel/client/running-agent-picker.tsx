import { Pressable, Text, View } from 'react-native'
import type { ViewStyle } from 'react-native'
import { toDisplayText } from './display-text'
import { useThemeColors } from './theme-context'
import type { RunningAgentChoice, RunningAgentSelection } from './use-running-agent-selection'

type RunningAgentPickerProps = {
  choices: readonly RunningAgentChoice[]
  selected: RunningAgentSelection | null
  // The last choice was turned down.
  refused?: boolean
  onChoose: (workspaceId: string) => void
  onOpen?: (workspaceId: string) => void
  onClear?: () => void
  textColor: string
  accentColor: string
}

const ROW = {
  minHeight: 44,
  alignSelf: 'stretch',
  justifyContent: 'center',
  paddingHorizontal: 14,
  borderRadius: 8,
  borderWidth: 1,
} as const

type SelectedAgentProps = Pick<RunningAgentPickerProps, 'onOpen' | 'onClear' | 'textColor' | 'accentColor'> & {
  selected: RunningAgentSelection
  row: ViewStyle
}

// The selected agent, which opens its workspace, and the way to drop it.
const SelectedAgent = ({ selected, onOpen, onClear, textColor, accentColor, row }: SelectedAgentProps) => {
  const frame = { ...row, borderColor: accentColor, borderWidth: 2 }
  const content = (
    <>
      <Text style={{ color: accentColor, fontSize: 12 }}>Selected agent</Text>
      <Text style={{ color: accentColor }}>{toDisplayText(selected.label)}</Text>
      <Text style={{ color: textColor, fontSize: 12 }}>{selected.state}</Text>
      <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(selected.workspaceId)}</Text>
    </>
  )
  return (
    <>
      {onOpen === undefined ? (
        <View style={frame}>{content}</View>
      ) : (
        <Pressable
          accessibilityRole="button"
          testID={`running-agent-${selected.workspaceId}`}
          onPress={() => onOpen(selected.workspaceId)}
          style={frame}
        >
          {content}
        </Pressable>
      )}
      {onClear === undefined ? null : (
        <Pressable accessibilityRole="button" testID="clear-running-agent-selection" onPress={onClear} style={row}>
          <Text style={{ color: textColor }}>Clear selection</Text>
        </Pressable>
      )}
    </>
  )
}

export const RunningAgentPicker = ({
  choices,
  selected,
  refused,
  onChoose,
  onOpen,
  onClear,
  textColor,
  accentColor,
}: RunningAgentPickerProps) => {
  const { border } = useThemeColors()
  if (choices.length === 0 && selected === null && !refused) return null
  const row = { ...ROW, borderColor: border }
  const remaining = choices.filter(({ workspaceId }) => workspaceId !== selected?.workspaceId)
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={{ color: textColor, fontSize: 14, fontWeight: '600' }}>
        Running agents
      </Text>
      {refused ? (
        <Text accessibilityRole="alert" style={{ color: textColor }}>
          That agent is no longer available
        </Text>
      ) : null}
      {selected === null ? null : (
        <SelectedAgent
          selected={selected}
          onOpen={onOpen}
          onClear={onClear}
          textColor={textColor}
          accentColor={accentColor}
          row={row}
        />
      )}
      {remaining.map((choice) => (
        <Pressable
          accessibilityRole="button"
          key={choice.workspaceId}
          testID={`running-agent-${choice.workspaceId}`}
          onPress={() => onChoose(choice.workspaceId)}
          style={row}
        >
          <Text style={{ color: textColor }}>{toDisplayText(choice.label)}</Text>
          <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(choice.workspaceId)}</Text>
        </Pressable>
      ))}
    </View>
  )
}
