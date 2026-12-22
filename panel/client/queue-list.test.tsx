import { describe, expect, it } from 'vitest'
import type { Answers } from './answer-form.tsx'
import { QueueList } from './queue-list'
import { renderElement } from './testing/render-element'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const answers: Answers = {
  draftOf: () => {
    throw new Error('an empty queue has no draft')
  },
  change: () => {},
  submit: () => {},
  last: null,
}

type QueueItem = Parameters<typeof QueueList>[0]['queue'][number]

const queueAnswers: Answers = { ...answers, draftOf: () => ({ answer: '', reply: null }) }

const renderQueueTexts = async (overrides: Partial<QueueItem> = {}): Promise<string[]> => {
  const item: QueueItem = {
    id: 'r-1',
    step: 's1',
    role: 'Dev A',
    type: 'question',
    text: 'Pending request',
    options: [],
    blocking: true,
    waitingTime: null,
    origin: 'request',
    stepTitle: 'Spec',
    ...overrides,
  }
  const renderer = await renderElement(
    <QueueList queue={[item]} omittedRequests={0} requestsUnreadable={false} answers={queueAnswers} textColor="#fff" accentColor="#08f" />,
  )
  return renderer.findAll((node) => (node.type as string) === 'Text').map((node) => node.children.join(''))
}

describe('QueueList', () => {
  it('card_shows_kind_role_and_step_title_on_one_line', async () => {
    const texts = await renderQueueTexts({ type: 'out_of_spec', role: 'Dev A', step: 's1', stepTitle: 'Spec' })

    expect(texts).toContain('Out of spec · Dev A · Spec')
  })

  it('card_hides_raw_type_and_step_id', async () => {
    const texts = await renderQueueTexts({ type: 'out_of_spec', role: 'Dev A', step: 's1', stepTitle: 'Spec' })

    expect(texts).toContain('Out of spec · Dev A · Spec')
    expect(texts.join('\n')).not.toMatch(/out_of_spec|s1/)
  })

  it('card_line_strips_unsafe_text_in_role_and_step_title', async () => {
    const texts = await renderQueueTexts({ role: 'Dev\u202e A', stepTitle: 'Spec\u0000' })

    expect(texts).toContain('Question · Dev A · Spec')
  })

  it('card_shows_raw_type_for_prototype_key_type', async () => {
    const texts = await renderQueueTexts({ type: '__proto__' })

    expect(texts).toContain('__proto__ · Dev A · Spec')
  })

  it('announces "To decide" as a header', async () => {
    const renderer = await renderElement(
      <QueueList queue={[]} omittedRequests={0} requestsUnreadable={false} answers={answers} textColor="#fff" accentColor="#08f" />,
    )
    const title = renderer.find((node) => (node.type as string) === 'Text' && node.children.join('') === 'To decide')
    expect(title.props.accessibilityRole).toBe('header')
  })
})
