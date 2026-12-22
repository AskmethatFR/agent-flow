import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { stepOf, writePlan, writeRequests } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const STARTED_AT = '2026-10-22T10:00:00Z'

Given(
  'a plan of 6 planned steps and 1 proposed step, the 4th planned step in progress',
  function (this: PanelWorld): void {
    const planned = Array.from({ length: 6 }, (_, index) =>
      index === 3
        ? stepOf(`s${index + 1}`, 'Implementation', 'in_progress', STARTED_AT)
        : stepOf(`s${index + 1}`, `Step ${index + 1}`),
    )
    const proposed = { ...stepOf('p1', 'Proposed'), origin: 'proposed' }
    writePlan(this, {
      issue: '#363',
      title: 'Read the verdict',
      steps: [...planned.slice(0, 3), proposed, ...planned.slice(3)],
    })
    this.now = new Date(Date.parse(STARTED_AT) + 38 * 60_000)
  },
)

Then('the verdict starts with {string}', function (this: PanelWorld, expected: string): void {
  const [verdict = ''] = this.panel.textsIn('panel-verdict')
  assert.ok(verdict.startsWith(expected), `missing ${expected} in ${JSON.stringify(this.texts)}`)
})

Given('a plan whose steps are all done or not started', function (this: PanelWorld): void {
  writePlan(this, {
    issue: '#363',
    title: 'Read the verdict',
    steps: [
      stepOf('s1', 'Done', 'done', STARTED_AT, '2026-10-22T10:30:00Z'),
      stepOf('s2', 'Not started'),
    ],
  })
  this.now = new Date(Date.parse(STARTED_AT) + 38 * 60_000)
})

Then(
  'the verdict shows no "Step N of M" part and still says what waits on the operator',
  function (this: PanelWorld): void {
    const [verdict = ''] = this.panel.textsIn('panel-verdict')
    assert.doesNotMatch(verdict, /Step \d+ of \d+/)
    assert.ok(verdict.endsWith('Nothing is waiting for you.'), JSON.stringify(this.texts))
  },
)

Then('no verdict sentence shows', function (this: PanelWorld): void {
  assert.deepEqual(this.panel.textsIn('panel-verdict'), [])
})

Given('2 pending requests whose raised time cannot be read', function (this: PanelWorld): void {
  const steps = Array.from({ length: 7 }, (_, index) =>
    index === 3
      ? stepOf(`s${index + 1}`, 'Implementation', 'in_progress', STARTED_AT)
      : stepOf(`s${index + 1}`, `Step ${index + 1}`),
  )
  writePlan(this, { issue: '#363', title: 'Read the verdict', steps })
  this.now = new Date(Date.parse(STARTED_AT) + 38 * 60_000)
  writeRequests(
    this,
    Array.from({ length: 2 }, (_, index) => ({
      id: `r-${index + 1}`,
      at: 'yesterday',
      step: 's4',
      role: 'dev-a',
      type: 'question',
      text: `Question ${index + 1}`,
      blocking: true,
    })),
  )
})

Then('the verdict ends with {string} with no {string} part', function (this: PanelWorld, expected: string, excluded: string): void {
  const [verdict = ''] = this.panel.textsIn('panel-verdict')
  assert.ok(verdict.endsWith(expected), `missing ${expected} in ${JSON.stringify(this.texts)}`)
  assert.ok(!verdict.includes(excluded), `unexpected ${excluded} in ${JSON.stringify(this.texts)}`)
})
