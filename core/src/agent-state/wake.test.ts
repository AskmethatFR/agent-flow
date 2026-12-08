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

    expect(wakeOf(requests, 'dev-a-1', {})).toEqual({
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
    expect(wakeOf(requests, 'dev-a-1', {})).toBeNull()
  })

  // The host keys a receipt file by the message id; an id of dots only could name a folder, not a file.
  it.each([['.'], ['..'], ['...']])('gives no wake for the id %s, made only of dots, on a valid request line', (id) => {
    const requests = `${requestLine(id)}\n`
    expect(validateRequests(requests).accepted).toBe(true)

    expect(wakeOf(requests, id, {})).toBeNull()
  })

  it.each([['a.b'], ['.a'], ['a.']])('wakes for the id %s, which holds a dot and something else', (id) => {
    expect(wakeOf(`${requestLine(id)}\n`, id, {})?.options.messageId).toBe(id)
  })

  const requests = `${requestLine('dev-a-1')}\n`

  it.each([
    ['no permission field', {}],
    ['an empty list', { pendingPermissions: [] }],
    ['null', { pendingPermissions: null }],
    ['undefined', { pendingPermissions: undefined }],
    ['another attention reason', { attentionReason: 'finished' }],
    ['an error attention reason', { attentionReason: 'error' }],
    ['a null attention reason', { attentionReason: null }],
  ])('wakes an agent that waits on no permission: %s', (_name, agent) => {
    expect(wakeOf(requests, 'dev-a-1', agent)).not.toBeNull()
  })

  it.each([
    ['one pending permission', { pendingPermissions: [{ id: 'permission-1' }] }],
    ['two pending permissions', { pendingPermissions: [1, 2] }],
    ['the attention reason permission', { attentionReason: 'permission' }],
    ['the attention reason permission and an empty list', { attentionReason: 'permission', pendingPermissions: [] }],
    ['both set', { attentionReason: 'permission', pendingPermissions: [1] }],
    ['a string', { pendingPermissions: 'permission-1' }],
    ['an empty string', { pendingPermissions: '' }],
    ['a number', { pendingPermissions: 1 }],
    ['zero', { pendingPermissions: 0 }],
    ['false', { pendingPermissions: false }],
    ['an object', { pendingPermissions: { length: 0 } }],
  ])('gives no wake to an agent that waits on a permission, or whose permissions are not a list: %s', (_name, agent) => {
    expect(wakeOf(requests, 'dev-a-1', agent)).toBeNull()
  })
})
