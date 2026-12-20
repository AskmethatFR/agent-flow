import { act, create } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import type { Answers } from './answer-form.tsx'
import { QueueList } from './queue-list'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const answers: Answers = {
  draftOf: () => {
    throw new Error('an empty queue has no draft')
  },
  change: () => {},
  submit: () => {},
  last: null,
}

describe('QueueList', () => {
  it('announces "To decide" as a header', async () => {
    let renderer!: ReturnType<typeof create>
    await act(async () => {
      renderer = create(
        <QueueList queue={[]} omittedRequests={0} requestsUnreadable={false} answers={answers} textColor="#fff" accentColor="#08f" />,
      )
    })
    const title = renderer.root.find((node) => (node.type as string) === 'Text' && node.children.join('') === 'To decide')
    expect(title.props.accessibilityRole).toBe('header')
  })
})
