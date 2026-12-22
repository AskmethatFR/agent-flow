import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { decisionOf, openPanel, selectStep, stepOf, writeDecisions, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const stepTitle = 'Design'
const kinds = ['decision', 'step_event', 'question', 'deviation'] as const
const labels = ['Decision', 'Step', 'Question', 'Deviation'] as const

const writeEntries = (world: PanelWorld, entries: readonly { kind: string; role?: string }[]): void => {
  world.expectedStep = stepTitle
  writePlan(world, {
    issue: '#375',
    title: 'Decision journal',
    steps: [stepOf('s1', stepTitle)],
  })
  writeDecisions(
    world,
    entries.map(({ kind, role = 'dev-a' }, index) => ({
      ...decisionOf('s1', `Entry ${index + 1}`, `because entry ${index + 1}`, [], role),
      kind,
    })),
  )
}

Given('a step with an entry of kind {string}', function (this: PanelWorld, kind: string) {
  writeEntries(this, [{ kind }])
})

Given('a step with one entry of each kind', function (this: PanelWorld) {
  writeEntries(this, kinds.map((kind) => ({ kind })))
})

Given('a step with an entry logged by role {string}', function (this: PanelWorld, role: string) {
  writeEntries(this, [{ kind: 'decision', role }])
})

When('I select the step', async function (this: PanelWorld) {
  await openPanel(this)
  await selectStep(this, this.expectedStep)
})

Then('the entry shows the tag {string}', function (this: PanelWorld, label: string) {
  assert.ok(this.panel.textsIn('step-detail').includes(label), JSON.stringify(this.texts))
})

Then('no two of the four tags share the same styling', function (this: PanelWorld) {
  const styles = labels.map((label) => this.panel.textPropsOf(label).style)
  for (const [index, style] of styles.entries()) {
    assert.ok(style !== undefined, `${labels[index]} has no style`)
    for (const other of styles.slice(index + 1)) assert.notDeepEqual(style, other)
  }
})

Then('the entry shows the role {string} next to its kind tag', function (this: PanelWorld, role: string) {
  const detail = this.panel.textsIn('step-detail')
  const tagAt = detail.indexOf('Decision')
  assert.ok(tagAt >= 0, JSON.stringify(detail))
  assert.equal(detail[tagAt + 1], role, JSON.stringify(detail))
})
