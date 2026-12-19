import { Pressable, Text, View } from 'react-native'
import { toDisplayText } from './display-text'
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

export const RunningAgentPicker = ({
  choices,
  selected,
  onChoose,
  onOpen,
  onClear,
  textColor,
  accentColor,
}: RunningAgentPickerProps) => {
  if (choices.length === 0 && selected === null) return null
  const remaining = choices.filter(({ workspaceId }) => workspaceId !== selected?.workspaceId)
  const selectedRow =
    selected === null ? null : (
      <View>
        <Text style={{ color: accentColor }}>Selected agent</Text>
        <Text style={{ color: accentColor }}>{toDisplayText(selected.label)}</Text>
        <Text style={{ color: textColor }}>{selected.state}</Text>
      </View>
    )
  const selectedContent =
    selected !== null && onOpen !== undefined ? (
      <Pressable
        testID={`running-agent-${selected.workspaceId}`}
        onPress={() => onOpen(selected.workspaceId)}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        {selectedRow}
      </Pressable>
    ) : (
      selectedRow
    )
  return (
    <View>
      {selectedContent}
      {selected !== null && onClear !== undefined ? (
        <Pressable
          testID="clear-running-agent-selection"
          onPress={onClear}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: textColor }}>Clear selection</Text>
        </Pressable>
      ) : null}
      {remaining.map((choice) => (
        <Pressable
          key={choice.workspaceId}
          testID={`running-agent-${choice.workspaceId}`}
          onPress={() => onChoose(choice.workspaceId)}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: textColor }}>{toDisplayText(choice.label)}</Text>
        </Pressable>
      ))}
    </View>
  )
}
