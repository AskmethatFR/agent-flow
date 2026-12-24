import { Text, View } from 'react-native'
import { toDisplayText } from './display-text.ts'
import { useThemeColors } from './theme-context'
import type { ThemeColors } from './theme-context'
import type { SnapshotReply } from './use-snapshot-polling.ts'

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type Summary = NonNullable<Snapshot['summary']>

export type MobileSummaryProps = {
  summary: Summary
  issueLine: string | null
  title: string | null
  textColor: string
  accentColor: string
}

type Segment = Summary['segments'][number]

const NOTHING_WAITING = 'Nothing is waiting for you.'

const segmentColorOf = (segment: Segment, colors: ThemeColors, accentColor: string): string => {
  if (segment === 'contradicted') return colors.statusWarning
  if (segment === 'in_progress') return accentColor
  if (segment === 'done') return colors.foregroundMuted
  return colors.border
}

// Each status has its own height and corner, so segments still differ without colour.
const SEGMENT_LOOKS: Record<Segment, { word: string; height: number; borderRadius: number }> = {
  todo: { word: 'Upcoming', height: 3, borderRadius: 1.5 },
  in_progress: { word: 'In progress', height: 10, borderRadius: 5 },
  done: { word: 'Done', height: 6, borderRadius: 3 },
  contradicted: { word: 'Contradicted', height: 10, borderRadius: 0 },
}

const segmentStyleOf = (segment: Segment, colors: ThemeColors, accentColor: string) => ({
  flex: 1,
  height: SEGMENT_LOOKS[segment].height,
  borderRadius: SEGMENT_LOOKS[segment].borderRadius,
  backgroundColor: segmentColorOf(segment, colors, accentColor),
})

type HeadingProps = { issueLine: string | null; title: string | null; textColor: string; colors: ThemeColors }

const Heading = ({ issueLine, title, textColor, colors }: HeadingProps) => (
  <>
    {issueLine === null ? null : (
      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{toDisplayText(issueLine)}</Text>
    )}
    {title === null ? null : <Text style={{ color: textColor, fontSize: 20, fontWeight: '600' }}>{toDisplayText(title)}</Text>}
  </>
)

type SegmentsProps = { segments: Summary['segments']; colors: ThemeColors; accentColor: string }

const StepSegments = ({ segments, colors, accentColor }: SegmentsProps) => (
  <View testID="mobile-step-segments" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 2 }}>
    {segments.map((segment, at) => (
      <View
        // biome-ignore lint/suspicious/noArrayIndexKey: segments carry no id; their order is the plan step order
        key={at}
        testID="mobile-step-segment"
        accessible
        accessibilityLabel={`Step ${at + 1}: ${SEGMENT_LOOKS[segment].word}`}
        style={segmentStyleOf(segment, colors, accentColor)}
      />
    ))}
  </View>
)

type LinesProps = { summary: Summary; textColor: string; colors: ThemeColors }

const CurrentStepLines = ({ summary, textColor, colors }: LinesProps) => (
  <>
    {summary.stepPosition === undefined ? null : (
      <Text style={{ color: textColor, fontSize: 14, fontWeight: '600' }}>{toDisplayText(summary.stepPosition)}</Text>
    )}
    {summary.stepTitle === undefined ? null : (
      <Text style={{ color: textColor, fontSize: 14, fontWeight: '600' }}>{toDisplayText(summary.stepTitle)}</Text>
    )}
    {summary.stepTime === undefined ? null : (
      <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>{toDisplayText(summary.stepTime)}</Text>
    )}
  </>
)

const EvidenceLines = ({ summary, colors }: Pick<LinesProps, 'summary' | 'colors'>) => (
  <>
    {summary.scenarios === undefined ? null : (
      <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>{toDisplayText(summary.scenarios)}</Text>
    )}
    {summary.contradictedClaims === undefined ? null : (
      <Text style={{ color: colors.statusWarning, fontSize: 13 }}>{toDisplayText(summary.contradictedClaims)}</Text>
    )}
    {summary.proposedSteps === undefined ? null : (
      <Text style={{ color: colors.statusWarning, fontSize: 13 }}>{toDisplayText(summary.proposedSteps)}</Text>
    )}
  </>
)

const WaitingLine = ({ summary, textColor, colors }: LinesProps) => {
  if (summary.waiting === undefined) return null
  const color = summary.waiting === NOTHING_WAITING ? textColor : colors.statusWarning
  return <Text style={{ color, fontSize: 14, fontWeight: '600' }}>{toDisplayText(summary.waiting)}</Text>
}

export const MobileSummary = ({ summary, issueLine, title, textColor, accentColor }: MobileSummaryProps) => {
  const colors = useThemeColors()
  return (
    <View testID="mobile-summary" style={{ gap: 6 }}>
      <Heading issueLine={issueLine} title={title} textColor={textColor} colors={colors} />
      <StepSegments segments={summary.segments} colors={colors} accentColor={accentColor} />
      <CurrentStepLines summary={summary} textColor={textColor} colors={colors} />
      <EvidenceLines summary={summary} colors={colors} />
      <WaitingLine summary={summary} textColor={textColor} colors={colors} />
    </View>
  )
}
