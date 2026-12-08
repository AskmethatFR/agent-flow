import { describe, expect, it } from 'vitest'
import { validateRequests } from '../contracts'
import { wakeOf } from './wake'

const requestLine = (id: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    id,
    at: '2026-12-08T09:45:00.000Z',
    step: 'S1',
    role: 'dev-a',
    type: 'question',
    text: 'Which table holds the orders for the nightly export?',
    blocking: true,
    ...extra,
  })

describe('wakeOf', () => {
  it('builds the fixed content-free wake for an id on a valid request line, steering the agent', () => {
    const requests = `${requestLine('dev-b-1')}\n${requestLine('dev-a-1')}\n`
    expect(validateRequests(requests).accepted).toBe(true)

    expect(wakeOf(requests, 'dev-a-1')).toEqual({
      text: 'agent-flow: a response to request dev-a-1 is available; read it from responses.jsonl',
      options: { activeTurnBehavior: 'steer', messageId: 'dev-a-1' },
    })
  })

  it.each([
    ['an empty file', ''],
    ['a file that holds only other ids', `${requestLine('dev-b-1')}\n`],
    ['a line the contract refuses', `${requestLine('dev-a-1', { blocking: 'yes' })}\n`],
    ['a line that is not JSON', 'dev-a-1\n'],
  ])('gives no wake for an id that is on no valid request line: %s', (_name, requests) => {
    expect(wakeOf(requests, 'dev-a-1')).toBeNull()
  })
})
