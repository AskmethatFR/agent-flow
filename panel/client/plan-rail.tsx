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

export const PlanRail = ({ snapshot, compact, textColor, errorColor, accentColor }: PlanRailProps) => {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  const rowStyle = compact ? undefined : { flexDirection: 'row' as const }
  const cellStyle = compact ? undefined : { flex: 1 }
  return (
    <View>
      {snapshot.issue === null ? null : <Text style={{ color: textColor }}>{toDisplayText(snapshot.issue)}</Text>}
      {snapshot.title === null ? null : <Text style={{ color: textColor }}>{toDisplayText(snapshot.title)}</Text>}
      {snapshot.steps.length === 0 ? (
        <Text style={{ color: textColor }}>{emptyStepsCopyOf(snapshot.stepSource)}</Text>
      ) : null}
      <View testID="plan-steps-row" style={rowStyle}>
        {snapshot.steps.map((step) => (
          <View key={step.id} style={cellStyle}>
            <Pressable
              onPress={() => setSelectedStepId(step.id)}
              accessibilityRole="button"
              accessibilityState={{ expanded: step.id === selectedStepId }}
              style={{ minHeight: 44 }}
            >
              <ObservedRole step={step} textColor={textColor} />
              <Text style={{ color: textColor }}>{`${toDisplayText(step.title)} (${toDisplayText(step.status)})`}</Text>
              {step.timeSpent === null ? null : (
                <Text style={{ color: textColor }}>{toDisplayText(step.timeSpent.label)}</Text>
              )}
              {step.id === snapshot.currentStepId ? <Text style={{ color: accentColor }}>Current</Text> : null}
              {step.origin === 'proposed' ? <Text style={{ color: accentColor }}>Proposed</Text> : null}
              {step.looping === true ? <Text style={{ color: accentColor }}>Looping</Text> : null}
              {step.id === snapshot.currentStepId && snapshot.currentAgent !== null ? (
                <>
                  <Text style={{ color: textColor }}>{`Agent: ${toDisplayText(snapshot.currentAgent.role)}`}</Text>
                  <Text style={{ color: textColor }}>{snapshot.currentAgent.state}</Text>
                </>
              ) : null}
            </Pressable>
            {step.id === selectedStepId ? (
              <StepDetail
                status={step.status}
                ranTool={step.ranTool}
                decisions={step.decisions}
                omittedDecisions={step.omittedDecisions}
                facts={step.facts}
                textColor={textColor}
              />
            ) : null}
          </View>
        ))}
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
