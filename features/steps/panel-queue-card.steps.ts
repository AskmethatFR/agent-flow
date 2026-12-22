import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const at = '2026-12-22T09:00:00Z'
const now = new Date('2026-12-22T12:00:00Z')

const snapshotOf = (steps: readonly Record<string, unknown>[], requests: readonly Record<string, unknown>[] = []) =>
  buildSnapshot(
    {
      plan: JSON.stringify({ issue: '#366', title: 'Queue card', steps }),
      requests: requests.map((request) => JSON.stringify(request)).join('\n'),
    },
    now,
  )

const serve = (world: PanelWorld, snapshot: ReturnType<typeof buildSnapshot>): void => {
  world.daemon = { [getSnapshotRpc.name]: async () => ({ kind: 'snapshot', snapshot }) }
}

const requestOf = (role: string, type: string, step: string): Record<string, unknown> => ({
  id: 'r-1',
  at,
  step,
  role,
  type,
  text: 'Pending request',
  blocking: true,
})

Given(
  'a pending {word} request from role {string} on the plan step titled {string}',
  function (this: PanelWorld, type: string, role: string, title: string): void {
    serve(this, snapshotOf([{ ...stepOf('s1', title, 'in_progress', at), role }], [requestOf(role, type, 's1')]))
  },
)

Given('a pending out_of_spec request from role {string} attached to no step', function (this: PanelWorld, role: string): void {
  const snapshot = snapshotOf([{ ...stepOf('s1', 'Spec', 'in_progress', at), role }])
  const item = {
    id: 'r-1',
    step: null,
    role,
    type: 'out_of_spec',
    text: 'Pending request',
    options: [],
    blocking: true,
    waitingTime: null,
    origin: 'request' as const,
  }
  serve(this, { ...snapshot, queue: [item], pendingTotal: 1 })
})

Given(
  'a pending question request from role {string} on a step that is not in the plan, with id {string}',
  function (this: PanelWorld, role: string, step: string): void {
    serve(this, snapshotOf([{ ...stepOf('s1', 'Spec', 'in_progress', at), role }], [requestOf(role, 'question', step)]))
  },
)

Then('the card shows {string}', function (this: PanelWorld, expected: string): void {
  assert.ok(this.panel.textsIn('to-decide').includes(expected), JSON.stringify(this.texts))
})
