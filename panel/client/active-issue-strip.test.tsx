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
    renderer = create(<ActiveIssueStrip state={state} textColor="#fff" errorColor="#f00" compact={false} />)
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
        attentionRefresh: 'poll',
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

  it('strip_shows_plain_label', async () => {
    const plain = entry('w7', '', '', 'progressing')
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: [
          {
            ...plain,
            label: 'Running agent · w7',
            snapshot: { ...plain.snapshot, issue: null, title: null },
          },
        ],
        omittedActiveIssues: 0,
      },
    })

    expect(textsOf(renderer.toJSON())).toEqual(['Running agent · w7', 'Progressing'])
    await act(async () => renderer.unmount())
  })

  it('strip_plan_entry_as_before', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: [entry('w1', '#42', 'Add login', 'waiting_on_you')],
        omittedActiveIssues: 0,
      },
    })

    expect(textsOf(renderer.toJSON())).toEqual(['#42', 'Add login', 'Waiting on you'])
    await act(async () => renderer.unmount())
  })

  it('shows_current_workspace_only_above_the_one_fallback_issue', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-workspace-only',
        attentionRefresh: 'poll',
        entries: [entry('w1', '#42', 'Add login', 'waiting_on_you')],
        omittedActiveIssues: 0,
      },
    })

    expect(textsOf(renderer.toJSON())).toEqual(['Current workspace only', '#42', 'Add login', 'Waiting on you'])
    await act(async () => renderer.unmount())
  })

  it('shows_current_workspace_only_and_no_issue_row_when_fallback_snapshot_unreadable', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-workspace-only',
        attentionRefresh: 'poll',
        entries: [],
        omittedActiveIssues: 0,
      },
    })

    const texts = textsOf(renderer.toJSON())
    expect(texts).toEqual(['Current workspace only'])
    expect(texts.filter((text) => text.startsWith('#'))).toEqual([])
    await act(async () => renderer.unmount())
  })

  it('says_no_active_issues_on_empty_current_project_reply_without_partial_scope_label', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: [],
        omittedActiveIssues: 0,
      },
    })

    const texts = textsOf(renderer.toJSON())
    expect(texts).toEqual(['No active issues.'])
    expect(texts).not.toContain('Current workspace only')
    await act(async () => renderer.unmount())
  })

  it('keeps_no_active_issues_off_empty_current_workspace_only_reply', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-workspace-only',
        attentionRefresh: 'poll',
        entries: [],
        omittedActiveIssues: 0,
      },
    })

    const texts = textsOf(renderer.toJSON())
    expect(texts).toEqual(['Current workspace only'])
    expect(texts).not.toContain('No active issues.')
    await act(async () => renderer.unmount())
  })

  it('lists_twenty_issues_and_says_active_issues_not_shown_one_and_no_omitted_line_when_none', async () => {
    const omitted = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: Array.from({ length: 20 }, (_, index) =>
          entry(`w${index + 1}`, `#${index + 1}`, `Issue ${index + 1}`, 'progressing'),
        ),
        omittedActiveIssues: 1,
      },
    })

    const omittedTexts = textsOf(omitted.toJSON())
    expect(omittedTexts.filter((text) => /^#\d+$/.test(text))).toHaveLength(20)
    expect(omittedTexts).toHaveLength(61)
    expect(omittedTexts.at(-1)).toBe('Active issues not shown: 1')
    await act(async () => omitted.unmount())

    const none = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: [entry('w1', '#1', 'Issue 1', 'progressing')],
        omittedActiveIssues: 0,
      },
    })
    expect(textsOf(none.toJSON())).not.toContain('Active issues not shown: 0')
    expect(textsOf(none.toJSON()).some((text) => text.startsWith('Active issues not shown:'))).toBe(false)
    await act(async () => none.unmount())
  })

  it('shows_agent_flow_cannot_read_this_workspace_when_discovery_refuses', async () => {
    const renderer = await renderStrip({
      kind: 'reply',
      reply: { kind: 'refused', reason: 'unknown-worktree' },
    })

    expect(textsOf(renderer.toJSON())).toEqual(['Agent Flow cannot read this workspace.'])
    await act(async () => renderer.unmount())
  })

  it('shows_active_issues_could_not_be_loaded_without_transport_detail', async () => {
    const renderer = await renderStrip({ kind: 'unreachable' })

    const texts = textsOf(renderer.toJSON())
    expect(texts).toEqual(['Active issues could not be loaded.'])
    expect(texts.join(' ')).not.toContain('secret transport detail')
    await act(async () => renderer.unmount())
  })

  it('keeps_issue_listed_with_its_snapshot_error_rows', async () => {
    const issue = entry('w1', '#42', 'Add login', 'progressing')
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: [
          {
            ...issue,
            snapshot: {
              ...issue.snapshot,
              errors: [{ file: 'plan.json', location: null, field: null, message: 'malformed' }],
            },
          },
        ],
        omittedActiveIssues: 0,
      },
    })

    expect(textsOf(renderer.toJSON())).toEqual(['#42', 'Add login', 'Progressing', 'plan.json · malformed'])
    await act(async () => renderer.unmount())
  })

  it('shows_hostile_title_and_error_text_stripped_and_bounded_with_attention_readable', async () => {
    const hostile = `${String.fromCodePoint(0x202e)}evil${String.fromCodePoint(0x07)}`
    const long = 'x'.repeat(300)
    const issue = entry('w1', `#${hostile}`, `${long}${hostile}`, 'waiting_on_you')
    const renderer = await renderStrip({
      kind: 'reply',
      reply: {
        kind: 'active-issues',
        scope: 'current-project',
        attentionRefresh: 'poll',
        entries: [
          {
            ...issue,
            snapshot: {
              ...issue.snapshot,
              errors: [{ file: `f${hostile}`, location: null, field: null, message: `${long}${hostile}` }],
            },
          },
        ],
        omittedActiveIssues: 0,
      },
    })

    const texts = textsOf(renderer.toJSON())
    const title = texts.find((text) => text.startsWith('x'))
    const error = texts.find((text) => text.startsWith('fevil'))
    expect(texts).toContain('#evil')
    expect(texts).toContain('Waiting on you')
    expect(Array.from(title ?? '')).toHaveLength(200)
    expect(Array.from(error ?? '')).toHaveLength(200)
    expect(error ?? '').toContain('fevil')
    expect(texts.join(' ')).not.toContain(String.fromCodePoint(0x202e))
    expect(texts.join(' ')).not.toContain(String.fromCodePoint(0x07))
    await act(async () => renderer.unmount())
  })

  it.each([
    [{ kind: 'loading' }, 'Loading active issues…', '#fff'],
    [{ kind: 'unreachable' }, 'Active issues could not be loaded.', '#f00'],
    [
      { kind: 'reply', reply: { kind: 'refused', reason: 'unknown-worktree' } },
      'Agent Flow cannot read this workspace.',
      '#f00',
    ],
  ] as const)('shows fixed copy for %j', async (state, copy, color) => {
    const renderer = await renderStrip(state)

    expect(textsOf(renderer.toJSON())).toEqual([copy])
    expect((renderer.toJSON() as ReactTestRendererJSON).props.style).toEqual({ color })
    await act(async () => renderer.unmount())
  })
})
