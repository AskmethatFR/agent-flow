import { Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import { cardStyle, useThemeColors } from './theme-context'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Agents = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']['agents']

// One row per plan role: its label and the state text core wrote. No plan, no card.
export const AgentsCard = ({ agents }: { agents: Agents }) => {
  const colors = useThemeColors()
  return agents === undefined ? null : (
    <View testID="agents-card" style={cardStyle(colors)}>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 14, fontWeight: '600' }}>
        Agents
      </Text>
      {agents.map((agent) => (
        <View key={agent.role} testID="agent-row" style={{ gap: 2 }}>
          <Text style={{ color: colors.foreground, fontSize: 14 }}>{toDisplayText(agent.label)}</Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{toDisplayText(agent.state)}</Text>
          {agent.model === undefined ? null : (
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{toDisplayText(agent.model)}</Text>
          )}
          {agent.loop === undefined ? null : (
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{agent.loop}</Text>
          )}
        </View>
      ))}
    </View>
  )
}
