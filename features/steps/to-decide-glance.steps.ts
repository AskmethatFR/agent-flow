import assert from 'node:assert/strict'
import { Given, Then } from '@cucumber/cucumber'
import { openPanel, stepOf, writePlan, writeRequests } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const startedAt = '2026-11-02T09:00:00Z'

const writeQueuePlan = (world: PanelWorld): void => {
  world.now = new Date('2026-11-02T12:00:00Z')
  writePlan(world, {
    issue: '#360',
    title: 'To decide glance',
    steps: [stepOf('s4', 'Implement', 'in_progress', startedAt)],
  })
}

const requestLine = (id: string, at: string, text = `Question ${id}`): Record<string, unknown> => ({
  id,
  at,
  step: 's4',
  role: 'dev-a',
  type: 'question',
  text,
  blocking: true,
})

const writeQueue = (world: PanelWorld, count: number): void => {
  writeQueuePlan(world)
  writeRequests(
    world,
    Array.from({ length: count }, (_, index) =>
      requestLine(`r-${index + 1}`, new Date(Date.parse('2026-11-02T09:00:00Z') + index * 60_000).toISOString()),
    ),
  )
}

const badgeOf = (world: PanelWorld): string => {
  const section = world.panel.textsIn('to-decide')
  assert.equal(section[0], 'To decide', JSON.stringify(world.texts))
  return section[1] ?? ''
}

const styles = {
  amber: { backgroundColor: '#fa0', color: '#000' },
  muted: { backgroundColor: '#333', color: '#aaa' },
}

Given('a queue of {int} pending requests', function (this: PanelWorld, count: number): void {
  writeQueue(this, count)
})

Given('{int} pending requests, {int} listed and {int} omitted', function (this: PanelWorld, count: number, listed: number, omitted: number): void {
  assert.equal(count, listed + omitted, `inconsistent split ${count}, ${listed}, ${omitted}`)
  writeQueue(this, count)
})

Given('no pending request', function (this: PanelWorld): void {
  writeQueue(this, 0)
})

Given(
  '2 pending requests {string} and {string} and the panel open',
  async function (this: PanelWorld, first: string, second: string): Promise<void> {
    writeQueuePlan(this)
    const at = '2026-11-02T10:00:00Z'
    writeRequests(this, [requestLine(first, at), requestLine(second, at)])
    await openPanel(this)
  },
)

Given(
  'pending requests {string} raised at {word} and {string} raised at {word}',
  function (this: PanelWorld, first: string, firstAt: string, second: string, secondAt: string): void {
    writeQueuePlan(this)
    writeRequests(this, [
      requestLine(first, `2026-11-02T${firstAt}:00Z`, first),
      requestLine(second, `2026-11-02T${secondAt}:00Z`, second),
    ])
  },
)

Then('the To decide badge shows {string}', function (this: PanelWorld, expected: string): void {
  assert.equal(badgeOf(this), expected, JSON.stringify(this.texts))
})

Then(
  'the To decide badge shows {string} in the {word} style',
  function (this: PanelWorld, expected: string, style: 'amber' | 'muted'): void {
    assert.equal(badgeOf(this), expected, JSON.stringify(this.texts))
    const expectedStyle = styles[style]
    assert.ok(expectedStyle !== undefined, `unknown style ${style}`)
    const rendered = this.panel.textPropsOf(expected).style as { backgroundColor?: string; color?: string }
    assert.equal(rendered.backgroundColor, expectedStyle.backgroundColor, JSON.stringify(this.texts))
    assert.equal(rendered.color, expectedStyle.color, JSON.stringify(this.texts))
  },
)

Then(
  '"Requests not shown: {int}" still ends the section',
  function (this: PanelWorld, count: number): void {
    const section = this.panel.textsIn('to-decide')
    assert.equal(section.at(-1), `Requests not shown: ${count}`, JSON.stringify(this.texts))
  },
)

Then('the To decide rows show {string} before {string}', function (this: PanelWorld, first: string, second: string): void {
  const section = this.panel.textsIn('to-decide')
  const firstAt = section.indexOf(`Request: ${first}`)
  const secondAt = section.indexOf(`Request: ${second}`)
  assert.ok(firstAt >= 0 && secondAt >= 0, JSON.stringify(section))
  assert.ok(firstAt < secondAt, JSON.stringify(section))
})
