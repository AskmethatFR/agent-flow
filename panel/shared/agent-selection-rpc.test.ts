import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import type { RunningAgentsReply, SelectAgentReply } from '@agent-flow/daemon/agent-selection'
import { getRunningAgentsRpc, selectAgentRpc } from './agent-selection-rpc'

const choice = { workspaceId: 'w7', label: 'Running agent · w7', state: 'running' as const }

describe('getRunningAgentsRpc', () => {
  it('is named get-running-agents', () => {
    expect(getRunningAgentsRpc.name).toBe('get-running-agents')
  })

  it('mirrors the daemon reply field for field', () => {
    expectTypeOf<z.output<typeof getRunningAgentsRpc.output>>().toEqualTypeOf<RunningAgentsReply>()
  })

  it('accepts a bounded workspaceId and refuses anything else', () => {
    expect(getRunningAgentsRpc.input.safeParse({ workspaceId: 'w1' }).success).toBe(true)
    expect(getRunningAgentsRpc.input.safeParse({ workspaceId: '' }).success).toBe(false)
    expect(getRunningAgentsRpc.input.safeParse({ workspaceId: 'x'.repeat(257) }).success).toBe(false)
    expect(getRunningAgentsRpc.input.safeParse({ workspaceId: 'w1', extra: 1 }).success).toBe(false)
    expect(getRunningAgentsRpc.input.safeParse({}).success).toBe(false)
  })

  it('accepts a choices reply and a refusal', () => {
    const reply = { kind: 'running-agents' as const, choices: [choice] }
    expect(getRunningAgentsRpc.output.parse(reply)).toEqual(reply)
    const refused = { kind: 'refused' as const, reason: 'unknown-worktree' as const }
    expect(getRunningAgentsRpc.output.parse(refused)).toEqual(refused)
  })

  it('accepts at most twenty choices', () => {
    const choices = Array.from({ length: 20 }, (_, index) => ({
      ...choice,
      workspaceId: `w${index + 1}`,
    }))

    expect(getRunningAgentsRpc.output.safeParse({ kind: 'running-agents', choices }).success).toBe(true)
    expect(
      getRunningAgentsRpc.output.safeParse({
        kind: 'running-agents',
        choices: [...choices, { ...choice, workspaceId: 'w21' }],
      }).success,
    ).toBe(false)
  })

  it('requires a running state and a bounded workspaceId on each choice', () => {
    const withChoice = (overrides: Record<string, unknown>) => ({
      kind: 'running-agents',
      choices: [{ ...choice, ...overrides }],
    })

    expect(getRunningAgentsRpc.output.safeParse(withChoice({ state: 'stopped' })).success).toBe(false)
    expect(getRunningAgentsRpc.output.safeParse(withChoice({ workspaceId: '' })).success).toBe(false)
    expect(getRunningAgentsRpc.output.safeParse(withChoice({ workspaceId: 'x'.repeat(257) })).success).toBe(false)
    expect(getRunningAgentsRpc.output.safeParse(withChoice({ extra: true })).success).toBe(false)
    expect(getRunningAgentsRpc.output.safeParse({ kind: 'running-agents', choices: [{ workspaceId: 'w7' }] }).success).toBe(
      false,
    )
  })

  it('rejects another kind, another refusal reason or another field', () => {
    expect(getRunningAgentsRpc.output.safeParse({ kind: 'refused', reason: 'ineligible-agent' }).success).toBe(false)
    expect(getRunningAgentsRpc.output.safeParse({ kind: 'running-agents', choices: [], extra: 1 }).success).toBe(false)
    expect(getRunningAgentsRpc.output.safeParse({ kind: 'other' }).success).toBe(false)
  })
})

describe('selectAgentRpc', () => {
  it('is named select-agent', () => {
    expect(selectAgentRpc.name).toBe('select-agent')
  })

  it('mirrors the daemon reply field for field', () => {
    expectTypeOf<z.output<typeof selectAgentRpc.output>>().toEqualTypeOf<SelectAgentReply>()
  })

  it('accepts the current workspace and the chosen workspace id only', () => {
    expect(selectAgentRpc.input.safeParse({ workspaceId: 'w1', chosenWorkspaceId: 'w7' }).success).toBe(true)
    expect(selectAgentRpc.input.safeParse({ workspaceId: 'w1' }).success).toBe(false)
    expect(selectAgentRpc.input.safeParse({ workspaceId: '', chosenWorkspaceId: 'w7' }).success).toBe(false)
    expect(selectAgentRpc.input.safeParse({ workspaceId: 'w1', chosenWorkspaceId: '' }).success).toBe(false)
    expect(
      selectAgentRpc.input.safeParse({ workspaceId: 'w1', chosenWorkspaceId: 'x'.repeat(257) }).success,
    ).toBe(false)
    expect(selectAgentRpc.input.safeParse({ workspaceId: 'w1', chosenWorkspaceId: 'w7', extra: 1 }).success).toBe(false)
  })

  it('accepts a selection and both refusals', () => {
    const selected = { kind: 'selected' as const, selection: choice }
    expect(selectAgentRpc.output.parse(selected)).toEqual(selected)
    for (const reason of ['unknown-worktree', 'ineligible-agent'] as const) {
      const refused = { kind: 'refused' as const, reason }
      expect(selectAgentRpc.output.parse(refused)).toEqual(refused)
    }
  })

  it('rejects an unknown refusal reason, a non-running selection or an extra field', () => {
    expect(selectAgentRpc.output.safeParse({ kind: 'refused', reason: 'other' }).success).toBe(false)
    expect(selectAgentRpc.output.safeParse({ kind: 'selected', selection: { ...choice, state: 'stopped' } }).success).toBe(
      false,
    )
    expect(selectAgentRpc.output.safeParse({ kind: 'selected', selection: choice, extra: 1 }).success).toBe(false)
    expect(selectAgentRpc.output.safeParse({ kind: 'selected' }).success).toBe(false)
  })
})
