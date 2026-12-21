import { act, create } from 'react-test-renderer'
import type { ReactTestRendererJSON } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { PlanRail } from './plan-rail'
import type { SnapshotReply } from './use-snapshot-polling'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Snapshot = Extract<SnapshotReply, { kind: 'snapshot' }>['snapshot']
type SnapshotError = Snapshot['errors'][number]

const snapshotOf = (errors: SnapshotError[]): Snapshot => ({
  issue: '#42',
  title: 'Add login',
  steps: [],
  currentStepId: null,
  currentAgent: null,
  ci: null,
  unattachedFacts: [],
  omittedUnattachedFacts: 0,
  queue: [],
  omittedRequests: 0,
  requestsUnreadable: false,
  errors,
})

const textsOf = (node: ReactTestRendererJSON | ReactTestRendererJSON[] | null): string[] => {
  if (node === null) return []
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child))
  const children = node.children ?? []
  if (node.type === 'Text') return [children.map((child) => (typeof child === 'string' ? child : '')).join('')]
  return children.flatMap((child) => (typeof child === 'string' ? [] : textsOf(child)))
}

const renderRail = async (snapshot: Snapshot) => {
  let renderer!: ReturnType<typeof create>
  await act(async () => {
    renderer = create(
      <PlanRail snapshot={snapshot} toDecide={null} compact textColor="#fff" errorColor="#f00" accentColor="#08f" />,
    )
  })
  return renderer
}

describe('PlanRail', () => {
  it('shows each snapshot error as one display line with every part that is set', async () => {
    const renderer = await renderRail(
      snapshotOf([
        { file: 'plan.json', location: null, field: null, message: 'malformed' },
        { file: 'plan.json', location: 3, field: 'steps', message: 'bad step' },
      ]),
    )

    expect(textsOf(renderer.toJSON())).toEqual([
      '#42',
      'Add login',
      'No steps yet.',
      'Snapshot errors',
      'plan.json · malformed',
      'plan.json · 3 · steps · bad step',
    ])
    await act(async () => renderer.unmount())
  })

  it('strips control characters and bounds a hostile error line to one display line', async () => {
    const hostile = `${String.fromCodePoint(0x202e)}evil${String.fromCodePoint(0x07)}`
    const long = 'x'.repeat(300)
    const renderer = await renderRail(
      snapshotOf([{ file: `f${hostile}`, location: null, field: null, message: `${long}${hostile}` }]),
    )

    const texts = textsOf(renderer.toJSON())
    const error = texts.find((text) => text.startsWith('fevil'))
    expect(Array.from(error ?? '')).toHaveLength(200)
    expect(error ?? '').toContain('fevil')
    expect(texts.join(' ')).not.toContain(String.fromCodePoint(0x202e))
    expect(texts.join(' ')).not.toContain(String.fromCodePoint(0x07))
    await act(async () => renderer.unmount())
  })

  it('rail_no_steps_observed', async () => {
    const renderer = await renderRail({
      ...snapshotOf([]),
      issue: null,
      title: null,
      stepSource: 'observed',
    })

    expect(textsOf(renderer.toJSON())).toEqual(['No steps observed'])
    await act(async () => renderer.unmount())
  })

  it('rail_lists_unattached_choices', async () => {
    const renderer = await renderRail({
      ...snapshotOf([]),
      issue: null,
      title: null,
      stepSource: 'observed',
      unattachedFacts: [
        {
          origin: 'observed',
          source: 'AskUserQuestion',
          label: 'Question: Which table? - Answer: orders - 10:02 UTC',
        },
      ],
    })

    expect(textsOf(renderer.toJSON())).toEqual([
      'No steps observed',
      'Observed',
      'Question: Which table? - Answer: orders - 10:02 UTC',
      'Source: AskUserQuestion',
    ])
    await act(async () => renderer.unmount())
  })

  it('rail_shows_step_role', async () => {
    const renderer = await renderRail({
      ...snapshotOf([]),
      issue: null,
      title: null,
      stepSource: 'observed',
      steps: [
        {
          id: 'observed-1',
          title: 'Dev lane T1 #1391',
          role: 'agentic-team:dev-mid',
          status: 'in_progress',
          origin: 'observed',
          timeSpent: null,
          decisions: [],
          omittedDecisions: 0,
          facts: [],
          omittedFacts: 0,
          ranTool: false,
        },
      ],
      currentStepId: 'observed-1',
    })

    expect(textsOf(renderer.toJSON())).toEqual([
      'agentic-team:dev-mid',
      'Dev lane T1 #1391',
      'in_progress',
      'Current',
    ])
    await act(async () => renderer.unmount())
  })
})
