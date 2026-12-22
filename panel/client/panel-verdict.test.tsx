import { describe, expect, it } from 'vitest'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { SnapshotFiles } from '@agent-flow/core/snapshot'
import { renderPanel } from './testing/render-panel'

const NOW = new Date('2026-10-22T10:38:00Z')
const STARTED_AT = '2026-10-22T10:00:00Z'

const planOf = (): string =>
  JSON.stringify({
    issue: '#358',
    title: 'Read the verdict',
    steps: Array.from({ length: 7 }, (_, index) => ({
      id: `s${index + 1}`,
      title: index === 3 ? 'Implementation' : `Step ${index + 1}`,
      role: 'dev-a',
      status: index === 3 ? 'in_progress' : 'todo',
      origin: 'planned',
      startedAt: index === 3 ? STARTED_AT : null,
      endedAt: null,
    })),
  })

const renderSnapshot = async (files: SnapshotFiles) => {
  const snapshot = buildSnapshot(files, NOW)
  return renderPanel(async (method) => {
    if (method === 'get-active-issues') {
      return { kind: 'active-issues', scope: 'current-project', entries: [], omittedActiveIssues: 0, attentionRefresh: 'poll' }
    }
    if (method === 'get-running-agents') return { kind: 'running-agents', choices: [] }
    if (method === 'get-snapshot') return { kind: 'snapshot', snapshot }
    throw new Error(`unexpected RPC ${method}`)
  })
}

const requestsOf = (count: number, wait: number): string => {
  const at = new Date(NOW.getTime() - wait * 60_000).toISOString()
  return Array.from({ length: count }, (_, index) =>
    JSON.stringify({
      id: `r-${index + 1}`,
      at,
      step: 's4',
      role: 'dev-a',
      type: 'question',
      text: `Question ${index + 1}`,
      blocking: true,
    }),
  ).join('\n')
}

describe('panel verdict', () => {
  it('bdd_panel_verdict_s1_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.startsWith('Step 4 of 7, Implementation for 38 min.')).toBe(true)
    await panel.unmount()
  })

  it.each([
    [1, 12, '1 decision is waiting for you, the oldest for 12 min.'],
    [4, 68, '4 decisions are waiting for you, the oldest for 68 min.'],
  ])('bdd_panel_verdict_s2_through_panel', async (count, wait, expected) => {
    const panel = await renderSnapshot({ plan: planOf(), requests: requestsOf(count, wait) })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.endsWith(expected)).toBe(true)
    await panel.unmount()
  })

  it('bdd_panel_verdict_s3_through_panel', async () => {
    const panel = await renderSnapshot({ plan: planOf() })
    const [verdict = ''] = panel.textsIn('panel-verdict')
    expect(verdict.endsWith('Nothing is waiting for you.')).toBe(true)
    await panel.unmount()
  })
})
