import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { queueTexts, raise, requestOf } from './to-decide-queue.steps.ts'
import type { QueueWorld } from './to-decide-queue.steps.ts'

// The request's text carries its id, so a queue row showing the request would name it.
Given(
  'requests.jsonl holds a line with the id {string} and the type {string}',
  function (this: QueueWorld, id: string, type: string) {
    raise(this, requestOf(id, type, 's2', `Request ${id}`, '2026-11-02T11:00:00Z'))
  },
)

// The error rows are the panel's last rows, below their "Snapshot errors" heading.
Then('the snapshot carries one error naming line {int} of requests.jsonl', function (this: QueueWorld, line: number) {
  const start = this.texts.indexOf('Snapshot errors')
  assert.ok(start >= 0, `no errors heading in ${JSON.stringify(this.texts)}`)
  assert.deepEqual(this.texts.slice(start + 1), [`requests.jsonl · ${line} · id · uses the reserved prefix drift:`])
})

Then('the To decide queue does not list {string}', function (this: QueueWorld, id: string) {
  const rows = queueTexts(this)
  assert.ok(!rows.some((row) => row.includes(id)), JSON.stringify(rows))
})
