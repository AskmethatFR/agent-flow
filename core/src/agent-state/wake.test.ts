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

// The host's own reading of an agent that may be woken: an empty list of pending permissions.
const idle = { pendingPermissions: [] }

describe('wakeOf', () => {
  it('builds the fixed content-free wake for an id on a valid request line, steering the agent', () => {
    const requests = `${requestLine('dev-b-1')}\n${requestLine('dev-a-1')}\n`
    expect(validateRequests(requests).accepted).toBe(true)

    expect(wakeOf(requests, 'dev-a-1', idle)).toEqual({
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
    expect(wakeOf(requests, 'dev-a-1', idle)).toBeNull()
  })

  // The host keys a receipt file by the message id; an id of dots only could name a folder, not a file.
  it.each([['.'], ['..'], ['...']])('gives no wake for the id %s, made only of dots, on a valid request line', (id) => {
    const requests = `${requestLine(id)}\n`
    expect(validateRequests(requests).accepted).toBe(true)

    expect(wakeOf(requests, id, idle)).toBeNull()
  })

  it.each([['a.b'], ['.a'], ['a.']])('wakes for the id %s, which holds a dot and something else', (id) => {
    expect(wakeOf(`${requestLine(id)}\n`, id, idle)?.options.messageId).toBe(id)
  })

  // Q4: a drift: id belongs to a computed drift item; an answer to its Detected row must not wake the agent
  // through a request line that took the same id.
  it.each([['drift:added_step:0123456789abcdef0123456789abcdef'], ['drift:']])(
    'gives no wake for the id %s, which takes the reserved drift: prefix, on a valid request line',
    (id) => {
      const requests = `${requestLine(id)}\n`
      expect(validateRequests(requests).accepted).toBe(true)

      expect(wakeOf(requests, id, idle)).toBeNull()
    },
  )

  it.each([['drift'], ['Drift:a'], ['a-drift:b']])('wakes for the id %s, which does not start with drift:', (id) => {
    expect(wakeOf(`${requestLine(id)}\n`, id, idle)?.options.messageId).toBe(id)
  })

  const requests = `${requestLine('dev-a-1')}\n`

  it.each([
    ['an empty list', { pendingPermissions: [] }],
    ['another attention reason', { pendingPermissions: [], attentionReason: 'finished' }],
    ['an error attention reason', { pendingPermissions: [], attentionReason: 'error' }],
    ['a null attention reason', { pendingPermissions: [], attentionReason: null }],
    ['a null archivedAt', { pendingPermissions: [], archivedAt: null }],
    ['no archivedAt', { pendingPermissions: [], status: 'idle' }],
    ['a running status', { pendingPermissions: [], status: 'running' }],
  ])('wakes an agent that waits on no permission and is open: %s', (_name, agent) => {
    expect(wakeOf(requests, 'dev-a-1', agent)).not.toBeNull()
  })

  // The recipient is read by the host just before the send: a reading with no usable permission list fails closed.
  it.each([
    ['no permission field', {}],
    ['null', { pendingPermissions: null }],
    ['undefined', { pendingPermissions: undefined }],
    ['another attention reason and no list', { attentionReason: 'finished' }],
  ])('gives no wake to an agent whose reading has no usable permission list: %s', (_name, agent) => {
    expect(wakeOf(requests, 'dev-a-1', agent)).toBeNull()
  })

  it.each([
    ['an archivedAt instant', { pendingPermissions: [], archivedAt: '2026-12-08T08:00:00.000Z' }],
    ['an empty archivedAt', { pendingPermissions: [], archivedAt: '' }],
    ['the status closed', { pendingPermissions: [], status: 'closed' }],
    ['the status closed and an archivedAt', { pendingPermissions: [], status: 'closed', archivedAt: 'x' }],
  ])('gives no wake to an agent that is archived or closed: %s', (_name, agent) => {
    expect(wakeOf(requests, 'dev-a-1', agent)).toBeNull()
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
