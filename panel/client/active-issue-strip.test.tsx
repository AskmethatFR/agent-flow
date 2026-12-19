import { act, create } from 'react-test-renderer'
import type { ReactTestRendererJSON } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { ActiveIssueStrip } from './active-issue-strip'
import type { ActiveIssuesState } from './use-active-issues'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type ActiveIssuesReply = Extract<ActiveIssuesState, { kind: 'reply' }>['reply']
type ActiveIssueEntry = Extract<ActiveIssuesReply, { kind: 'active-issues' }>['entries'][number]

const entry = (
  workspaceId: string,
  issue: string,
  title: string,
  attention: ActiveIssueEntry['attention'],
): ActiveIssueEntry => ({
  workspaceId,
  attention,
  snapshot: {
    issue,
    title,
    steps: [],
    currentStepId: null,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    errors: [],
  },
})

const textsOf = (node: ReactTestRendererJSON | ReactTestRendererJSON[] | null): string[] => {
  if (node === null) return []
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child))
  const children = node.children ?? []
  if (node.type === 'Text') return [children.map((child) => (typeof child === 'string' ? child : '')).join('')]
  return children.flatMap((child) => (typeof child === 'string' ? [] : textsOf(child)))
}

const renderStrip = async (state: ActiveIssuesState) => {
  let renderer!: ReturnType<typeof create>
  await act(async () => {
    renderer = create(<ActiveIssueStrip state={state} textColor="#fff" errorColor="#f00" />)
  })
  return renderer
}

describe('ActiveIssueStrip', () => {
  it('lists_every_issue_and_title_with_its_attention_in_reply_order', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        entries: [
          entry('w1', '#42', 'Add login', 'waiting_on_you'),
          entry('w2', '#43', 'Fix queue', 'looping'),
          entry('w3', '#44', 'Write docs', 'progressing'),
          entry('w4', '#45', 'Read snapshot', 'unknown'),
        ],
        omittedActiveIssues: 0,
      },
    })

    expect(textsOf(renderer.toJSON())).toEqual([
      '#42',
      'Add login',
      'Waiting on you',
      '#43',
      'Fix queue',
      'Looping',
      '#44',
      'Write docs',
      'Progressing',
      '#45',
      'Read snapshot',
      'Unknown',
    ])
    await act(async () => renderer.unmount())
  })

  it.each([
    [{ kind: 'loading' }, 'Loading active issues…', '#fff'],
    [{ kind: 'unreachable' }, 'Active issues cannot be read.', '#f00'],
    [
      { kind: 'reply', reply: { kind: 'refused', reason: 'unknown-worktree' } },
      'Active issues cannot be read.',
      '#f00',
    ],
  ] as const)('shows fixed copy for %j', async (state, copy, color) => {
    const renderer = await renderStrip(state)

    expect(textsOf(renderer.toJSON())).toEqual([copy])
    expect((renderer.toJSON() as ReactTestRendererJSON).props.style).toEqual({ color })
    await act(async () => renderer.unmount())
  })
})
