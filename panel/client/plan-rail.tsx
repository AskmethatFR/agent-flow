import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import { snapshotErrorLines } from './snapshot-error-line'
import { FactDetail, StepDetail } from './step-detail'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']

type PlanRailProps = {
  snapshot: Snapshot
  compact: boolean
  textColor: string
  errorColor: string
  accentColor: string
}
type RailStep = Snapshot['steps'][number]

const emptyStepsCopyOf = (stepSource: Snapshot['stepSource']): string =>
  stepSource === 'observed' ? 'No steps observed' : 'No steps yet.'

const ObservedRole = ({ step, textColor }: { step: RailStep; textColor: string }) =>
  step.origin === 'observed' ? <Text style={{ color: textColor }}>{toDisplayText(step.role)}</Text> : null

const PlanHeader = ({ snapshot, textColor }: { snapshot: Snapshot; textColor: string }) => (
  <>
    {snapshot.issue === null ? null : <Text style={{ color: textColor }}>{toDisplayText(snapshot.issue)}</Text>}
    {snapshot.title === null ? null : <Text style={{ color: textColor }}>{toDisplayText(snapshot.title)}</Text>}
    {snapshot.steps.length === 0 ? <Text style={{ color: textColor }}>{emptyStepsCopyOf(snapshot.stepSource)}</Text> : null}
  </>
)

const titleOf = (step: RailStep): string => {
  const title = toDisplayText(step.title)
  return title.trim() === '' ? 'Untitled step' : title
}

type StepSummaryProps = { step: RailStep; snapshot: Snapshot; textColor: string; accentColor: string }

const StepSummary = ({ step, snapshot, textColor, accentColor }: StepSummaryProps) => (
  <>
    <ObservedRole step={step} textColor={textColor} />
    <Text style={{ color: textColor }}>{titleOf(step)}</Text>
    <Text style={{ color: textColor }}>{toDisplayText(step.status)}</Text>
    {step.timeSpent === null ? null : <Text style={{ color: textColor }}>{toDisplayText(step.timeSpent.label)}</Text>}
    {step.id === snapshot.currentStepId ? <Text style={{ color: accentColor }}>Current</Text> : null}
    {step.origin === 'proposed' ? <Text style={{ color: accentColor }}>Proposed</Text> : null}
    {step.looping === true ? <Text style={{ color: accentColor }}>Looping</Text> : null}
    {step.id === snapshot.currentStepId && snapshot.currentAgent !== null ? (
      <>
        <Text style={{ color: textColor }}>{`Agent: ${toDisplayText(snapshot.currentAgent.role)}`}</Text>
        <Text style={{ color: textColor }}>{snapshot.currentAgent.state}</Text>
      </>
    ) : null}
  </>
)

export const PlanRail =({ snapshot, compact, textColor, errorColor, accentColor }: PlanRailProps) => {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  const cellStyle = compact ? undefined : { flex: 1 }
  const selectedStep = snapshot.steps.find((step) => step.id === selectedStepId)
  const detailOf = (step: RailStep) => (
    <StepDetail
      status={step.status}
      ranTool={step.ranTool}
      decisions={step.decisions}
      omittedDecisions={step.omittedDecisions}
      facts={step.facts}
      textColor={textColor}
    />
  )
  return (
    <View>
      <PlanHeader snapshot={snapshot} textColor={textColor} />
      <View style={compact ? undefined : { flexDirection: 'row', gap: 24 }}>
      <View testID="plan-steps-row" style={compact ? undefined : { flexDirection: 'row', flex: 2 }}>
        {snapshot.steps.map((step) => (
          <View key={step.id} style={cellStyle}>
            <Pressable
              onPress={() => setSelectedStepId(step.id)}
              accessibilityRole="button"
              accessibilityState={{ expanded: step.id === selectedStepId }}
              style={{ minHeight: 44 }}
            >
              <StepSummary step={step} snapshot={snapshot} textColor={textColor} accentColor={accentColor} />
            </Pressable>
            {compact && step.id === selectedStepId ? detailOf(step) : null}
          </View>
        ))}
      </View>
      {!compact && selectedStep !== undefined ? (
        <View testID="step-detail" style={{ flex: 1 }}>
          {detailOf(selectedStep)}
        </View>
      ) : null}
      </View>
      {snapshot.stepSource === 'observed'
        ? snapshot.unattachedFacts.map((fact) => (
            <FactDetail key={`${fact.origin}-${fact.source}-${fact.label}`} fact={fact} textColor={textColor} />
          ))
        : null}
      {snapshot.errors.length === 0 ? null : (
        <Text accessibilityRole="header" style={{ color: errorColor }}>
          Snapshot errors
        </Text>
      )}
      {snapshotErrorLines(snapshot.errors).map((row) => (
        <Text key={row.key} style={{ color: errorColor }}>
          {row.line}
        </Text>
      ))}
    </View>
  )
}
