import { useState } from 'react'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { pressedStyle } from './answer-form.tsx'
import { toDisplayText } from './display-text.ts'
import { MobileSummary } from './mobile-summary.tsx'
import { CompactQueueContext } from './queue-list'
import { snapshotErrorLines } from './snapshot-error-line'
import { agentRowOf, FactDetail, roleLabelOf, StepDetail } from './step-detail'
import { cardStyle, decorative, pillStyle, useThemeColors } from './theme-context'
import type { ThemeColors } from './theme-context'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']

type PlanRailProps = {
  snapshot: Snapshot
  toDecide: ReactNode
  // Wide draws it under To decide; left out when the caller places it itself, or there are no agents.
  agentsCard?: ReactNode
  compact: boolean
  textColor: string
  errorColor: string
  accentColor: string
}
type RailStep = Snapshot['steps'][number]

const STATUS_WORDS: Record<RailStep['status'], string> = {
  todo: 'Upcoming',
  in_progress: 'In progress',
  done: 'Done',
}

const statusWordOf = (step: RailStep): string => {
  if (step.origin === 'proposed' && step.status === 'todo') return 'Proposed · waiting for your approval'
  if (step.status === 'done' && step.facts.some((fact) => fact.origin === 'verified')) return 'Done · verified'
  return STATUS_WORDS[step.status]
}

const emptyStepsCopyOf = (stepSource: Snapshot['stepSource']): string =>
  stepSource === 'observed' ? 'No steps observed' : 'No steps yet.'

const ObservedRole = ({ step }: { step: RailStep }) => {
  const colors = useThemeColors()
  return step.origin === 'observed' ? (
    <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{toDisplayText(step.role)}</Text>
  ) : null
}

const headerIssueLineOf = (snapshot: Snapshot): string | null => {
  if (snapshot.issue === null) return null
  const issue = toDisplayText(snapshot.issue)
  const rawBranch = snapshot.worktreeBranch
  const branch = rawBranch === null || rawBranch === undefined ? '' : toDisplayText(rawBranch)
  return branch === '' ? issue : `${issue} · worktree ${branch}`
}

// The issue id and empty copy keep the foreground colour the tests pin; only size and weight follow the type scale.
const PlanHeader = ({ snapshot, compact, textColor }: { snapshot: Snapshot; compact: boolean; textColor: string }) => {
  const issueLine = headerIssueLineOf(snapshot)
  return (
    <>
      {issueLine === null ? null : <Text style={{ color: textColor, fontSize: 12 }}>{issueLine}</Text>}
      {snapshot.title === null ? null : (
        <Text style={{ color: textColor, fontSize: compact ? 22 : 26, fontWeight: '600' }}>{toDisplayText(snapshot.title)}</Text>
      )}
      {snapshot.verdict === undefined ? null : (
        <View testID="panel-verdict">
          <Text style={{ color: textColor, fontSize: 14 }}>{toDisplayText(snapshot.verdict)}</Text>
        </View>
      )}
      {snapshot.steps.length === 0 ? (
        <Text style={{ color: textColor, fontSize: 14 }}>{emptyStepsCopyOf(snapshot.stepSource)}</Text>
      ) : null}
    </>
  )
}

const titleOf = (step: RailStep): string => {
  const title = toDisplayText(step.title)
  return title.trim() === '' ? 'Untitled step' : title
}

type StepSummaryProps = { step: RailStep; snapshot: Snapshot; textColor: string; accentColor: string }

// The marker repeats the status Text as a shape: done filled, in progress filled with a ring, todo hollow.
const markerStyleOf = (step: RailStep, colors: ThemeColors) => {
  const circle = { width: 14, height: 14, borderRadius: 999, borderWidth: 2 }
  if (step.origin === 'proposed') return { ...circle, borderStyle: 'dashed', borderColor: colors.statusWarning } as const
  if (step.status === 'done') return { ...circle, borderColor: colors.foregroundMuted, backgroundColor: colors.foregroundMuted }
  if (step.status === 'in_progress') return { ...circle, borderColor: colors.surface2, backgroundColor: colors.accent }
  return { ...circle, borderColor: colors.foregroundMuted }
}

const StepMarker = ({ step }: { step: RailStep }) => <View {...decorative} style={markerStyleOf(step, useThemeColors())} />

const ContradictionPill = ({ facts }: { facts: RailStep['facts'] }) => {
  const colors = useThemeColors()
  const claims = facts.filter((fact) => fact.origin === 'contradicted').length
  return claims === 0 ? null : (
    <Text style={{ ...pillStyle, color: colors.surface0, backgroundColor: colors.statusDanger }}>
      {`${claims} ${claims === 1 ? 'claim' : 'claims'} contradicted`}
    </Text>
  )
}

// The Current pill keeps the accent as its text colour, so it is outlined rather than filled.
const StepPills = ({ step, snapshot, accentColor }: { step: RailStep; snapshot: Snapshot; accentColor: string }) => {
  const colors = useThemeColors()
  const warning = colors.statusWarning
  return (
    <>
      {step.id === snapshot.currentStepId ? (
        <Text style={{ ...pillStyle, color: accentColor, borderWidth: 1, borderColor: accentColor }}>Current</Text>
      ) : null}
      {step.origin === 'proposed' ? (
        <Text style={{ ...pillStyle, color: warning, borderWidth: 1, borderStyle: 'dashed', borderColor: warning }}>Proposed</Text>
      ) : null}
      {step.looping === true ? (
        <Text style={{ ...pillStyle, color: colors.surface0, backgroundColor: warning }}>Looping</Text>
      ) : null}
      <ContradictionPill facts={step.facts} />
      {step.pendingCount === undefined || step.pendingCount === 0 ? null : (
        <Text style={{ ...pillStyle, color: colors.surface0, backgroundColor: warning }}>
          {`${step.pendingCount} to decide`}
        </Text>
      )}
    </>
  )
}

// Role and state in the Agents card's words and colours.
const CurrentAgentLines = ({ agent, agents, textColor }: { agent: NonNullable<Snapshot['currentAgent']>; agents: Snapshot['agents']; textColor: string }) => {
  const { foregroundMuted } = useThemeColors()
  return (
    <>
      <Text style={{ color: textColor, fontSize: 12 }}>{`Agent: ${toDisplayText(roleLabelOf(agents, agent.role))}`}</Text>
      <Text style={{ color: foregroundMuted, fontSize: 12 }}>{toDisplayText(agentRowOf(agents, agent.role)?.state ?? agent.state)}</Text>
    </>
  )
}

const StepSummary = ({ step, snapshot, textColor, accentColor }: StepSummaryProps) => (
  <>
    <StepMarker step={step} />
    <ObservedRole step={step} />
    <Text style={{ color: textColor, fontSize: 14, fontWeight: step.id === snapshot.currentStepId ? '600' : '500' }}>
      {titleOf(step)}
    </Text>
    <Text style={{ color: textColor, fontSize: 12 }}>{statusWordOf(step)}</Text>
    {step.timeSpent === null ? null : (
      <Text style={{ color: textColor, fontSize: 12 }}>{toDisplayText(step.timeSpent.label)}</Text>
    )}
    <StepPills step={step} snapshot={snapshot} accentColor={accentColor} />
    {step.id === snapshot.currentStepId && snapshot.currentAgent !== null ? (
      <CurrentAgentLines agent={snapshot.currentAgent} agents={snapshot.agents} textColor={textColor} />
    ) : null}
  </>
)

const detailOf = (step: RailStep, snapshot: Snapshot, textColor: string) => (
  <StepDetail
    agents={snapshot.agents}
    heading={`Step ${snapshot.steps.indexOf(step) + 1} · ${titleOf(step)}`}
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

// A selected cell is raised; a proposed one is outlined dashed in the warning tone; the rest keep an invisible border.
const cellStyleOf = (step: RailStep, selected: boolean, colors: ThemeColors) => {
  const cell = { minHeight: 44, padding: 10, borderRadius: 10, borderWidth: 1, gap: 4 }
  if (selected) return { ...cell, borderColor: colors.border, backgroundColor: colors.surface2 }
  if (step.origin === 'proposed') return { ...cell, borderStyle: 'dashed', borderColor: colors.statusWarning } as const
  return { ...cell, borderColor: 'transparent' }
}

const StepsRow = ({ snapshot, compact, selectedStepId, onPress, textColor, accentColor }: StepsRowProps) => {
  const colors = useThemeColors()
  const row = (
    <View testID="plan-steps-row" style={compact ? { gap: 8 } : { flexDirection: 'row', flexGrow: 1, gap: 8 }}>
      {snapshot.steps.map((step) => (
        <View key={step.id} style={compact ? { gap: 8 } : { flex: 1, minWidth: 140 }}>
          <Pressable
            onPress={() => onPress(step.id)}
            accessibilityRole="button"
            accessibilityState={{ expanded: step.id === selectedStepId }}
            style={pressedStyle(cellStyleOf(step, step.id === selectedStepId, colors))}
          >
            <StepSummary step={step} snapshot={snapshot} textColor={textColor} accentColor={accentColor} />
          </Pressable>
          {compact && step.id === selectedStepId ? detailOf(step, snapshot, textColor) : null}
        </View>
      ))}
    </View>
  )
  // Wide: too many steps scroll inside their own row, never the whole page.
  return compact ? (
    row
  ) : (
    <ScrollView horizontal testID="plan-steps-scroll" contentContainerStyle={{ flexGrow: 1 }}>
      {row}
    </ScrollView>
  )
}

// Core gives a rejected plan.json no issue: its errors lead the panel instead of closing it.
const isPlanRejected = ({ issue, errors }: Snapshot): boolean => issue === null && errors.some(({ file }) => file === 'plan.json')

type SnapshotErrorsProps = { errors: Snapshot['errors']; errorColor: string; guidance?: string }

const SnapshotErrors = ({ errors, errorColor, guidance }: SnapshotErrorsProps) => {
  const colors = useThemeColors()
  return errors.length === 0 ? null : (
    <View style={{ ...cardStyle(colors), borderColor: errorColor }}>
      <Text accessibilityRole="header" style={{ color: errorColor, fontSize: 14, fontWeight: '600' }}>
        Snapshot errors
      </Text>
      {guidance === undefined ? null : <Text style={{ color: colors.foreground, fontSize: 14 }}>{guidance}</Text>}
      {snapshotErrorLines(errors).map((row) => (
        <Text key={row.key} style={{ color: errorColor }}>
          {row.line}
        </Text>
      ))}
    </View>
  )
}

const RailFooter = ({ snapshot, textColor, errorColor }: { snapshot: Snapshot; textColor: string; errorColor: string }) => (
  <>
    {snapshot.stepSource === 'observed'
      ? snapshot.unattachedFacts.map((fact) => (
          <FactDetail key={`${fact.origin}-${fact.source}-${fact.label}`} fact={fact} textColor={textColor} />
        ))
      : null}
    {isPlanRejected(snapshot) ? null : <SnapshotErrors errors={snapshot.errors} errorColor={errorColor} />}
  </>
)

// The panel passes null when a plan-less workspace has nothing to decide: the card is dropped, not left empty.
const ToDecideCard = ({ toDecide, compact }: { toDecide: ReactNode; compact: boolean }) => {
  const card = cardStyle(useThemeColors())
  return toDecide === null ? null : (
    <View testID="to-decide" style={card}>
      <CompactQueueContext.Provider value={compact}>{toDecide}</CompactQueueContext.Provider>
    </View>
  )
}

const summaryToShow = (snapshot: Snapshot, compact: boolean, fullPlanOpen: boolean): Snapshot['summary'] =>
  compact && !fullPlanOpen ? snapshot.summary : undefined

const selectedStepOf = (
  snapshot: Snapshot,
  pressedStepId: string | null,
  compact: boolean,
): { selectedStepId: string | null; selectedStep: RailStep | undefined } => {
  const selectedStepId = pressedStepId ?? (compact ? null : snapshot.currentStepId)
  return { selectedStepId, selectedStep: snapshot.steps.find((step) => step.id === selectedStepId) }
}

// Compact closes the open step on a second tap; wide always keeps one selected.
const pressedAfter = (pressed: string | null, stepId: string, compact: boolean): string | null =>
  compact && pressed === stepId ? null : stepId

// Wide only: To decide with the Agents card under it, in one column.
const SideColumn = ({ toDecide, agentsCard }: { toDecide: ReactNode; agentsCard: ReactNode }) =>
  toDecide === null && agentsCard === null ? null : (
    <View testID="side-column" style={{ flex: 1, gap: 20 }}>
      <ToDecideCard toDecide={toDecide} compact={false} />
      {agentsCard}
    </View>
  )

// To decide, with the selected step's detail beside it on wide.
const DecisionColumns = ({
  snapshot,
  toDecide,
  agentsCard,
  compact,
  selectedStep,
  textColor,
}: {
  snapshot: Snapshot
  toDecide: ReactNode
  agentsCard: ReactNode
  compact: boolean
  selectedStep: RailStep | undefined
  textColor: string
}) => {
  const card = cardStyle(useThemeColors())
  return (
    <View testID="panel-columns" style={compact ? { gap: 20 } : { flexDirection: 'row-reverse', gap: 20 }}>
      {compact ? <ToDecideCard toDecide={toDecide} compact /> : <SideColumn toDecide={toDecide} agentsCard={agentsCard} />}
      {!compact && selectedStep !== undefined ? (
        <View testID="step-detail" style={{ ...card, flex: 2 }}>
          {detailOf(selectedStep, snapshot, textColor)}
        </View>
      ) : null}
    </View>
  )
}

// A rejected plan with no observed step has nothing for a plan card to hold.
const PlanCard = (props: StepsRowProps) => {
  const card = cardStyle(useThemeColors())
  const empty = props.snapshot.steps.length === 0
  return empty && isPlanRejected(props.snapshot) ? null : (
    <View style={card}>
      <PlanHeader snapshot={props.snapshot} compact={props.compact} textColor={props.textColor} />
      {empty ? null : <StepsRow {...props} />}
    </View>
  )
}

const RejectedPlanNotice = ({ snapshot, errorColor }: { snapshot: Snapshot; errorColor: string }) =>
  isPlanRejected(snapshot) ? (
    <SnapshotErrors errors={snapshot.errors} errorColor={errorColor} guidance="Fix .agent-flow/plan.json: correct what each line below names." />
  ) : null

// The button that swaps the compact summary and the full plan.
const ViewButton = ({ label, textColor, onPress }: { label: string; textColor: string; onPress: () => void }) => {
  const colors = useThemeColors()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        minHeight: 44,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: textColor, fontSize: 14, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  )
}

type SummaryViewProps = {
  snapshot: Snapshot
  summary: NonNullable<Snapshot['summary']>
  toDecide: ReactNode
  textColor: string
  errorColor: string
  accentColor: string
  onOpen: () => void
}

const SummaryView = ({ snapshot, summary, toDecide, textColor, errorColor, accentColor, onOpen }: SummaryViewProps) => {
  const colors = useThemeColors()
  const card = cardStyle(colors)
  return (
    <View style={{ gap: 20 }}>
      <View style={card}>
        <MobileSummary
          summary={summary}
          issueLine={headerIssueLineOf(snapshot)}
          title={snapshot.title}
          textColor={textColor}
          accentColor={accentColor}
        />
      </View>
      <ToDecideCard toDecide={toDecide} compact />
      <ViewButton label="Open plan and decisions" textColor={textColor} onPress={onOpen} />
      <RailFooter snapshot={snapshot} textColor={textColor} errorColor={errorColor} />
    </View>
  )
}

export const PlanRail = ({ snapshot, toDecide, agentsCard = null, compact, textColor, errorColor, accentColor }: PlanRailProps) => {
  const [pressedStepId, setPressedStepId] = useState<string | null>(null)
  const [fullPlanOpen, setFullPlanOpen] = useState(false)
  // Wide opens on the current step until the operator presses one; compact shows nothing until a press.
  const { selectedStepId, selectedStep } = selectedStepOf(snapshot, pressedStepId, compact)
  const summary = summaryToShow(snapshot, compact, fullPlanOpen)
  if (summary !== undefined) {
    return (
      <SummaryView
        snapshot={snapshot}
        summary={summary}
        toDecide={toDecide}
        textColor={textColor}
        errorColor={errorColor}
        accentColor={accentColor}
        onOpen={() => setFullPlanOpen(true)}
      />
    )
  }
  // Compact with a summary: the full plan was opened from it, so it comes before To decide and offers the way back.
  const fromSummary = compact && snapshot.summary !== undefined
  const columns = (
    <DecisionColumns
      key="columns"
      snapshot={snapshot}
      toDecide={toDecide}
      agentsCard={agentsCard}
      compact={compact}
      selectedStep={selectedStep}
      textColor={textColor}
    />
  )
  const planCard = (
    <PlanCard
      key="plan"
      snapshot={snapshot}
      compact={compact}
      selectedStepId={selectedStepId}
      onPress={(stepId) => setPressedStepId((pressed) => pressedAfter(pressed, stepId, compact))}
      textColor={textColor}
      accentColor={accentColor}
    />
  )
  // Wide: column-reverse draws the plan block (header, steps row) on top while To decide stays first in reading order;
  // row-reverse puts To decide on the right of the step detail. Compact keeps the plain vertical order.
  return (
    <View style={{ gap: 20 }}>
      <RejectedPlanNotice snapshot={snapshot} errorColor={errorColor} />
      {fromSummary ?<ViewButton label="Back to summary" textColor={textColor} onPress={() => setFullPlanOpen(false)} /> : null}
      <View testID="plan-layout" style={compact ? { gap: 20 } : { flexDirection: 'column-reverse', gap: 20 }}>
        {fromSummary ? [planCard, columns] : [columns, planCard]}
      </View>
      <RailFooter snapshot={snapshot} textColor={textColor} errorColor={errorColor} />
    </View>
  )
}
