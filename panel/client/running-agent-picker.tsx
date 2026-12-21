import { Pressable, Text, View } from 'react-native'
import { toDisplayText } from './display-text'
import { useThemeColors } from './theme-context'
import type { RunningAgentChoice, RunningAgentSelection } from './use-running-agent-selection'

type RunningAgentPickerProps = {
  choices: readonly RunningAgentChoice[]
  selected: RunningAgentSelection | null
  onChoose: (workspaceId: string) => void
  onOpen?: (workspaceId: string) => void
  onClear?: () => void
  textColor: string
  accentColor: string
}

const ROW = { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 } as const

export const RunningAgentPicker = ({
  choices,
  selected,
  onChoose,
  onOpen,
  onClear,
  textColor,
  accentColor,
}: RunningAgentPickerProps) => {
  const { border } = useThemeColors()
  if (choices.length === 0 && selected === null) return null
  const row = { ...ROW, borderColor: border }
  const remaining = choices.filter(({ workspaceId }) => workspaceId !== selected?.workspaceId)
  const selectedRow =
    selected === null ? null : (
      <View>
        <Text style={{ color: accentColor, fontSize: 12 }}>Selected agent</Text>
        <Text style={{ color: accentColor }}>{toDisplayText(selected.label)}</Text>
        <Text style={{ color: textColor, fontSize: 12 }}>{selected.state}</Text>
      </View>
    )
  const selectedContent =
    selected !== null && onOpen !== undefined ? (
      <Pressable
        testID={`running-agent-${selected.workspaceId}`}
        onPress={() => onOpen(selected.workspaceId)}
        style={{ ...row, borderColor: accentColor }}
      >
        {selectedRow}
      </Pressable>
    ) : (
      selectedRow
    )
  return (
    <View style={{ gap: 8 }}>
      {selectedContent}
      {selected !== null && onClear !== undefined ? (
        <Pressable
          testID="clear-running-agent-selection"
          onPress={onClear}
          style={row}
        >
          <Text style={{ color: textColor }}>Clear selection</Text>
        </Pressable>
      ) : null}
      {remaining.map((choice) => (
        <Pressable
          key={choice.workspaceId}
          testID={`running-agent-${choice.workspaceId}`}
          onPress={() => onChoose(choice.workspaceId)}
          style={row}
        >
          <Text style={{ color: textColor }}>{toDisplayText(choice.label)}</Text>
        </Pressable>
      ))}
    </View>
  )
}
