import { describe, expect, it } from 'vitest'
import { MobileSummary } from './mobile-summary'
import { ThemeColorsContext } from './theme-context'
import type { ThemeColors } from './theme-context'
import { renderElement } from './testing/render-element'
import type { JsonElement } from './testing/render-element'
import type { SnapshotReply } from './use-snapshot-polling'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type Summary = NonNullable<Snapshot['summary']>

const colors: ThemeColors = {
  surface0: '#000',
  surface1: '#111',
  surface2: '#222',
  border: '#333',
  foreground: '#fff',
  foregroundMuted: '#aaa',
  accent: '#08f',
  accentForeground: '#000',
  statusSuccess: '#0a0',
  statusWarning: '#fa0',
  statusDanger: '#f00',
}

const fullSummary: Summary = {
  segments: ['todo', 'contradicted', 'in_progress', 'done'],
  stepPosition: 'Step 4 of 7',
  stepTitle: 'Implementation',
  stepTime: '38 min',
  scenarios: '3 of 5 scenarios green (verified)',
  contradictedClaims: '1 claim contradicted',
  proposedSteps: '1 proposed step',
  waiting: '4 decisions are waiting for you, the oldest for 68 min.',
}

const textsOf = (node: JsonElement | JsonElement[] | null): string[] => {
  if (node === null) return []
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child))
  const children = node.children ?? []
  if (node.type === 'Text') return [children.map((child) => (typeof child === 'string' ? child : '')).join('')]
  return children.flatMap((child) => (typeof child === 'string' ? [] : textsOf(child)))
}

const renderSummary = (
  summary: Summary,
  heading: { issueLine?: string | null; title?: string | null } = {},
) =>
  renderElement(
    <ThemeColorsContext.Provider value={colors}>
      <MobileSummary
        summary={summary}
        issueLine={heading.issueLine === undefined ? '#142 · worktree feat/magic-link' : heading.issueLine}
        title={heading.title === undefined ? 'Magic link' : heading.title}
        textColor="#fff"
        accentColor="#08f"
      />
    </ThemeColorsContext.Provider>,
  )

describe('MobileSummary', () => {
  it('shows the heading, every present summary line and one styled segment per step status', async () => {
    const renderer = await renderSummary(fullSummary)
    expect(textsOf(renderer.json())).toEqual([
      '#142 · worktree feat/magic-link',
      'Magic link',
      'Step 4 of 7',
      'Implementation',
      '38 min',
      '3 of 5 scenarios green (verified)',
      '1 claim contradicted',
      '1 proposed step',
      '4 decisions are waiting for you, the oldest for 68 min.',
    ])
    const segments = renderer.findAll((node) => node.props.testID === 'mobile-step-segment')
    expect(segments.map((node) => (node.props.style as { backgroundColor: string }).backgroundColor)).toEqual([
      colors.foregroundMuted,
      colors.statusDanger,
      colors.accent,
      colors.foregroundMuted,
    ])
    await renderer.unmount()
  })

  it('leaves unavailable lines out and shows the nothing-waiting sentence alone', async () => {
    const renderer = await renderSummary({ segments: [], waiting: 'Nothing is waiting for you.' }, { issueLine: '#142' })
    expect(textsOf(renderer.json())).toEqual(['#142', 'Magic link', 'Nothing is waiting for you.'])
    expect(renderer.findAll((node) => node.props.testID === 'mobile-step-segment')).toEqual([])
    await renderer.unmount()
  })

  it('leaves an absent heading and waiting line out', async () => {
    const renderer = await renderSummary({ segments: ['todo'] }, { issueLine: null, title: null })
    expect(textsOf(renderer.json())).toEqual([])
    expect(renderer.findAll((node) => node.props.testID === 'mobile-step-segment')).toHaveLength(1)
    await renderer.unmount()
  })

  it('strips control characters and bounds the heading and summary text', async () => {
    const hostile = `\u202e${'x'.repeat(249)}\u0007`
    const renderer = await renderSummary(
      { ...fullSummary, stepPosition: `\u202eStep 4 of 7`, stepTitle: `Implementation\u0007` },
      { issueLine: `#142\u202e`, title: hostile },
    )
    const texts = textsOf(renderer.json())
    expect(texts).toContain('#142')
    expect(texts).toContain('Step 4 of 7')
    expect(texts).toContain('Implementation')
    const shownTitle = texts.find((text) => text.startsWith('x')) ?? ''
    expect(Array.from(shownTitle)).toHaveLength(200)
    for (const text of texts) {
      expect(text.includes('\u202e')).toBe(false)
      expect(text.includes('\u0007')).toBe(false)
    }
    await renderer.unmount()
  })
})
