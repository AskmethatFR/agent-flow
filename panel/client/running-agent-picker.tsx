import { Pressable, Text, View } from 'react-native'
import { toDisplayText } from './display-text'
import type { RunningAgentChoice, RunningAgentSelection } from './use-running-agent-selection'

type RunningAgentPickerProps = {
  choices: readonly RunningAgentChoice[]
  selected: RunningAgentSelection | null
  onChoose: (workspaceId: string) => void
  textColor: string
  accentColor: string
}

export const RunningAgentPicker = ({ choices, selected, onChoose, textColor, accentColor }: RunningAgentPickerProps) => {
  if (choices.length === 0 && selected === null) return null
  const remaining = choices.filter(({ workspaceId }) => workspaceId !== selected?.workspaceId)
  return (
    <View>
      {selected === null ? null : (
        <View>
          <Text style={{ color: accentColor }}>Selected agent</Text>
          <Text style={{ color: accentColor }}>{toDisplayText(selected.label)}</Text>
          <Text style={{ color: textColor }}>{selected.state}</Text>
        </View>
      )}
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
