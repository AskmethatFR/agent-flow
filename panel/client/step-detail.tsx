import { Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type Decision = Snapshot['steps'][number]['decisions'][number]

type Fact = Snapshot['steps'][number]['facts'][number]

const BADGE: Record<Fact['origin'], string> = { verified: 'Verified', declared: 'Declared', observed: 'Observed' }

export const FactDetail = ({ fact: { origin, source, label }, textColor }: { fact: Fact; textColor: string }) => (
  <View>
    <Text style={{ color: textColor }}>{BADGE[origin]}</Text>
    <Text style={{ color: textColor }}>{toDisplayText(label)}</Text>
    <Text style={{ color: textColor }}>{`Source: ${toDisplayText(source)}`}</Text>
  </View>
)

type StepDetailProps = {
  status: Snapshot['steps'][number]['status']
  ranTool: Snapshot['steps'][number]['ranTool']
  decisions: readonly Decision[]
  omittedDecisions: number
  facts: readonly Fact[]
  textColor: string
}

export const StepDetail = ({ status, ranTool, decisions, omittedDecisions, facts, textColor }: StepDetailProps) => (
  <View>
    {decisions.length === 0 ? <Text style={{ color: textColor }}>No decision logged for this step.</Text> : null}
    {decisions.map(({ title, why, rejected, role, confidence }) => (
      <View key={`${role}-${title}-${why}`}>
        <Text style={{ color: textColor }}>{toDisplayText(title)}</Text>
        <Text style={{ color: textColor }}>{`Why: ${toDisplayText(why)}`}</Text>
        {rejected.length === 0 ? null : (
          <Text style={{ color: textColor }}>{`Rejected: ${toDisplayText(rejected.join(' · '))}`}</Text>
        )}
        <Text style={{ color: textColor }}>{`Role: ${toDisplayText(role)} · Confidence: ${confidence}`}</Text>
      </View>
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
