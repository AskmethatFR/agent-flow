import { useState } from 'react'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import { snapshotErrorLines } from './snapshot-error-line'
import { FactDetail, StepDetail } from './step-detail'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']

type PlanRailProps = {
  snapshot: Snapshot
  toDecide: ReactNode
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

const detailOf = (step: RailStep, textColor: string) => (
  <StepDetail
    status={step.status}
    ranTool={step.ranTool}
    decisions={step.decisions}
    omittedDecisions={step.omittedDecisions}
    facts={step.facts}
    textColor={textColor}
  />
)

type StepsRowProps = {
  snapshot: Snapshot
  compact: boolean
  selectedStepId: string | null
  onPress: (stepId: string) => void
  textColor: string
  accentColor: string
}

const StepsRow = ({ snapshot, compact, selectedStepId, onPress, textColor, accentColor }: StepsRowProps) => (
  <View testID="plan-steps-row" style={compact ? undefined : { flexDirection: 'row' }}>
    {snapshot.steps.map((step) => (
      <View key={step.id} style={compact ? undefined : { flex: 1 }}>
        <Pressable
          onPress={() => onPress(step.id)}
          accessibilityRole="button"
          accessibilityState={{ expanded: step.id === selectedStepId }}
          style={{ minHeight: 44 }}
        >
          <StepSummary step={step} snapshot={snapshot} textColor={textColor} accentColor={accentColor} />
        </Pressable>
        {compact && step.id === selectedStepId ? detailOf(step, textColor) : null}
      </View>
    ))}
  </View>
)

const RailFooter = ({ snapshot, textColor, errorColor }: { snapshot: Snapshot; textColor: string; errorColor: string }) => (
  <>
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
  </>
)

export const PlanRail = ({ snapshot, toDecide, compact, textColor, errorColor, accentColor }: PlanRailProps) => {
  const [pressedStepId, setPressedStepId] = useState<string | null>(null)
  // Wide opens on the current step until the operator presses one; compact shows nothing until a press.
  const selectedStepId = pressedStepId ?? (compact ? null : snapshot.currentStepId)
  const selectedStep = snapshot.steps.find((step) => step.id === selectedStepId)
  // Wide: column-reverse draws the plan block (header, steps row) on top while To decide stays first in reading order;
  // row-reverse puts To decide on the right of the step detail. Compact keeps the plain vertical order.
  return (
    <View>
      <View testID="plan-layout" style={compact ? undefined : { flexDirection: 'column-reverse', gap: 24 }}>
        <View testID="panel-columns" style={compact ? undefined : { flexDirection: 'row-reverse', gap: 24 }}>
          <View testID="to-decide" style={compact ? undefined : { flex: 1 }}>
            {toDecide}
          </View>
          {!compact && selectedStep !== undefined ? (
            <View testID="step-detail" style={{ flex: 2 }}>
              {detailOf(selectedStep, textColor)}
            </View>
          ) : null}
        </View>
        <View>
          <PlanHeader snapshot={snapshot} textColor={textColor} />
          <StepsRow
            snapshot={snapshot}
            compact={compact}
            selectedStepId={selectedStepId}
            onPress={setPressedStepId}
            textColor={textColor}
            accentColor={accentColor}
          />
        </View>
      </View>
      <RailFooter snapshot={snapshot} textColor={textColor} errorColor={errorColor} />
    </View>
  )
}
