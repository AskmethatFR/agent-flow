import { Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import { ExpandableText } from './expandable-text'
import { pillStyle, useThemeColors } from './theme-context'
import type { ThemeColors } from './theme-context'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type Decision = Snapshot['steps'][number]['decisions'][number]

type Fact = Snapshot['steps'][number]['facts'][number]

const BADGE: Record<Fact['origin'], string> = {
  verified: 'Verified',
  declared: 'Declared',
  observed: 'Observed',
  contradicted: 'Contradicted',
}

const KIND_LABELS: Record<NonNullable<Decision['kind']>, string> = {
  decision: 'Decision',
  step_event: 'Step',
  question: 'Question',
  deviation: 'Deviation',
}

// Origin pills: verified solid, declared dashed and muted, observed in the accent, contradicted in danger.
const badgeBordersOf = (colors: ThemeColors) =>
  ({
    verified: { borderColor: colors.border },
    declared: { borderColor: colors.foregroundMuted, borderStyle: 'dashed' },
    observed: { borderColor: colors.accent },
    contradicted: { borderColor: colors.statusDanger },
  }) as const satisfies Record<Fact['origin'], object>

const kindTagBordersOf = (colors: ThemeColors) =>
  ({
    decision: { borderColor: colors.accent },
    step_event: { borderColor: colors.statusSuccess },
    question: { borderColor: colors.statusWarning },
    deviation: { borderColor: colors.statusDanger },
  }) as const satisfies Record<NonNullable<Decision['kind']>, object>

const blockStyle = (colors: ThemeColors) => ({ borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12, gap: 4 })

export const FactDetail = ({ fact: { origin, source, label, age }, textColor }: { fact: Fact; textColor: string }) => {
  const colors = useThemeColors()
  return (
    <View style={blockStyle(colors)}>
      <Text style={{ ...pillStyle, ...badgeBordersOf(colors)[origin], borderWidth: 1, color: textColor }}>{BADGE[origin]}</Text>
      <Text style={{ color: textColor, fontSize: 14 }}>{toDisplayText(label)}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Text style={{ color: textColor, fontSize: 12 }}>{`Source: ${toDisplayText(source)}`}</Text>
        {age === undefined ? null : <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(age)}</Text>}
      </View>
    </View>
  )
}

// The Agents card's row for a role: one source for its label and state, so every surface reads the same.
export const agentRowOf = (agents: Snapshot['agents'], role: string) => agents?.find((agent) => agent.role === role)

export const roleLabelOf = (agents: Snapshot['agents'], role: string): string => agentRowOf(agents, role)?.label ?? role

type StepDetailProps = {
  agents: Snapshot['agents']
  heading: string
  status: Snapshot['steps'][number]['status']
  ranTool: Snapshot['steps'][number]['ranTool']
  decisions: readonly Decision[]
  omittedDecisions: number
  facts: readonly Fact[]
  textColor: string
}

type DecisionBlockProps = { decision: Decision; agents: Snapshot['agents']; textColor: string }

const DecisionBlock = ({ decision: { at, title, why, rejected, role, model, kind = 'decision', confidence }, agents, textColor }: DecisionBlockProps) => {
  const colors = useThemeColors()
  return (
    <View style={blockStyle(colors)}>
      <Text style={{ color: textColor, fontSize: 14, fontWeight: '500' }}>{toDisplayText(title)}</Text>
      <ExpandableText prefix="Why: " text={why} style={{ color: textColor, fontSize: 13 }} />
      {rejected.length === 0 ? null : (
        <Text style={{ color: textColor, fontSize: 13 }}>{`Rejected: ${toDisplayText(rejected.join(' · '))}`}</Text>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {at === null || at === undefined ? null : (
          <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(at)}</Text>
        )}
        <Text style={{ ...pillStyle, ...kindTagBordersOf(colors)[kind], borderWidth: 1, color: textColor }}>{KIND_LABELS[kind]}</Text>
        <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(roleLabelOf(agents, role))}</Text>
        {typeof model !== 'string' ? null : (
          <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(model)}</Text>
        )}
        <Text style={{ color: textColor, fontSize: 12 }}>{`Confidence: ${confidence}`}</Text>
      </View>
    </View>
  )
}

const factList = (facts: readonly Fact[], textColor: string) =>
  facts.map((fact) => <FactDetail key={`${fact.origin}-${fact.source}-${fact.label}`} fact={fact} textColor={textColor} />)

export const StepDetail = ({ agents, heading, status, ranTool, decisions, omittedDecisions, facts, textColor }: StepDetailProps) => (
  <View>
    <Text accessibilityRole="header" style={{ color: textColor, fontSize: 16, fontWeight: '600' }}>
      {heading}
    </Text>
    {factList(facts.filter((fact) => fact.origin === 'contradicted'), textColor)}
    {decisions.length === 0 ? <Text style={{ color: textColor, fontSize: 14 }}>No decisions yet.</Text> : null}
    {decisions.map((decision) => (
      <DecisionBlock key={`${decision.role}-${decision.title}-${decision.why}`} decision={decision} agents={agents} textColor={textColor} />
    ))}
    {omittedDecisions === 0 ? null : <Text style={{ color: textColor }}>{`Decisions not shown: ${omittedDecisions}`}</Text>}
    {factList(facts.filter((fact) => fact.origin !== 'contradicted'), textColor)}
    {status === 'done' && ranTool === false ? (
      <Text style={{ color: textColor }}>
        {toDisplayText('No test or mutation tool ran in this step, so it has no verified fact.')}
      </Text>
    ) : null}
  </View>
)
