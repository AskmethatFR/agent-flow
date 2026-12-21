import { Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import { pillStyle, useThemeColors } from './theme-context'
import type { ThemeColors } from './theme-context'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type Decision = Snapshot['steps'][number]['decisions'][number]

type Fact = Snapshot['steps'][number]['facts'][number]

const BADGE: Record<Fact['origin'], string> = { verified: 'Verified', declared: 'Declared', observed: 'Observed' }

// The origin pill: a verified fact is outlined solid, a declared one dashed and muted, an observed one in the accent.
const badgeBordersOf = (colors: ThemeColors) =>
  ({
    verified: { borderColor: colors.border },
    declared: { borderColor: colors.foregroundMuted, borderStyle: 'dashed' },
    observed: { borderColor: colors.accent },
  }) as const satisfies Record<Fact['origin'], object>

const blockStyle = (colors: ThemeColors) => ({ borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12, gap: 4 })

export const FactDetail = ({ fact: { origin, source, label }, textColor }: { fact: Fact; textColor: string }) => {
  const colors = useThemeColors()
  return (
    <View style={blockStyle(colors)}>
      <Text style={{ ...pillStyle, ...badgeBordersOf(colors)[origin], borderWidth: 1, color: textColor }}>{BADGE[origin]}</Text>
      <Text style={{ color: textColor, fontSize: 14 }}>{toDisplayText(label)}</Text>
      <Text style={{ color: textColor, fontSize: 12 }}>{`Source: ${toDisplayText(source)}`}</Text>
    </View>
  )
}

type StepDetailProps = {
  status: Snapshot['steps'][number]['status']
  ranTool: Snapshot['steps'][number]['ranTool']
  decisions: readonly Decision[]
  omittedDecisions: number
  facts: readonly Fact[]
  textColor: string
}

const DecisionBlock = ({ decision: { title, why, rejected, role, confidence }, textColor }: { decision: Decision; textColor: string }) => (
  <View style={blockStyle(useThemeColors())}>
    <Text style={{ color: textColor, fontSize: 14, fontWeight: '500' }}>{toDisplayText(title)}</Text>
    <Text style={{ color: textColor, fontSize: 13 }}>{`Why: ${toDisplayText(why)}`}</Text>
    {rejected.length === 0 ? null : (
      <Text style={{ color: textColor, fontSize: 13 }}>{`Rejected: ${toDisplayText(rejected.join(' · '))}`}</Text>
    )}
    <Text style={{ color: textColor, fontSize: 12 }}>{`Role: ${toDisplayText(role)} · Confidence: ${confidence}`}</Text>
  </View>
)

export const StepDetail = ({ status, ranTool, decisions, omittedDecisions, facts, textColor }: StepDetailProps) => (
  <View>
    {decisions.length === 0 ? <Text style={{ color: textColor, fontSize: 14 }}>No decision logged for this step.</Text> : null}
    {decisions.map((decision) => (
      <DecisionBlock key={`${decision.role}-${decision.title}-${decision.why}`} decision={decision} textColor={textColor} />
    ))}
    {omittedDecisions === 0 ? null : <Text style={{ color: textColor }}>{`Decisions not shown: ${omittedDecisions}`}</Text>}
    {facts.map((fact) => (
      <FactDetail key={`${fact.origin}-${fact.source}-${fact.label}`} fact={fact} textColor={textColor} />
    ))}
    {status === 'done' && ranTool === false ? (
      <Text style={{ color: textColor }}>
        {toDisplayText('No test or mutation tool ran in this step, so it has no verified fact.')}
      </Text>
    ) : null}
  </View>
)
