import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { buildSnapshot, factEntriesOf } from '@agent-flow/core/snapshot'
import { decisionOf, openPanelOnReply, selectStep, stepOf } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

type AgeWorld = PanelWorld & { factLabel: string; replyAt: (now: Date) => unknown }

const stepTitle = 'Design'
const snapshotAt = new Date('2026-12-01T12:00:00.000Z')
const minutesFromSnapshot = (minutes: number): Date => new Date(snapshotAt.getTime() + minutes * 60_000)

const planText = (): string => JSON.stringify({ issue: '#351', title: 'Verified fact age', steps: [stepOf('s1', stepTitle)] })

const lineOf = (tool: string, at: Date): string =>
  JSON.stringify({
    at: at.toISOString(),
    tool,
    step: 's1',
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    ...(tool === 'stryker' ? { detected: 8, surviving: 2 } : { passed: 3, total: 5, failedSuites: 0 }),
  })

// Core reads the host-recorded line and computes the age; only the label is the scenario's own text.
const listVerifiedFact = (world: AgeWorld, label: string, tool: string, at: Date): void => {
  const line = lineOf(tool, at)
  world.expectedStep = stepTitle
  world.factLabel = label
  world.replyAt = (now) => {
    const snapshot = buildSnapshot({ plan: planText(), verifiedFacts: factEntriesOf(line, line) }, now)
    const steps = snapshot.steps.map((step) => ({ ...step, facts: step.facts.map((fact) => ({ ...fact, label })) }))
    return { kind: 'snapshot', snapshot: { ...snapshot, steps } }
  }
  world.snapshotReply = world.replyAt(snapshotAt)
}

const factRow = (world: AgeWorld, badge: string): string[] => {
  const detail = world.panel.textsIn('step-detail')
  const start = detail.indexOf(badge)
  assert.ok(start >= 0, JSON.stringify(detail))
  return detail.slice(start)
}

Given(
  'a step whose snapshot lists the verified fact {string} from {string}, recorded {int} minutes before the snapshot',
  function (this: AgeWorld, label: string, tool: string, minutes: number) {
    listVerifiedFact(this, label, tool, minutesFromSnapshot(-minutes))
  },
)

Given(
  'a step whose snapshot lists a verified fact from {string}, recorded {int} {word} before the snapshot',
  function (this: AgeWorld, tool: string, amount: number, unit: string) {
    const elapsed: number | undefined = { seconds: 1000, minutes: 60_000, hours: 3_600_000 }[unit]
    assert.ok(elapsed)
    listVerifiedFact(this, '3 of 5 passed', tool, new Date(snapshotAt.getTime() - amount * elapsed))
  },
)

Given(
  'a step whose snapshot lists a verified fact from {string}, recorded {int} minutes after the snapshot',
  function (this: AgeWorld, tool: string, minutes: number) {
    listVerifiedFact(this, '3 of 5 passed', tool, minutesFromSnapshot(minutes))
  },
)

Given(
  'a step whose snapshot lists the declared fact {string} from {string}',
  function (this: AgeWorld, label: string, source: string) {
    const snapshot = buildSnapshot({ plan: planText(), decisions: JSON.stringify(decisionOf('s1', label)) }, snapshotAt)
    assert.equal(snapshot.steps[0]?.facts[0]?.source, source)
    this.expectedStep = stepTitle
    this.factLabel = label
    this.snapshotReply = { kind: 'snapshot', snapshot }
  },
)

When(
  'the snapshot is refreshed {int} minutes later and I open the detail of that step',
  async function (this: AgeWorld, minutes: number) {
    await openPanelOnReply(this, this.replyAt(minutesFromSnapshot(minutes)))
    await selectStep(this, this.expectedStep)
  },
)

Then(
  'the step detail lists {string} with a Verified badge, the source {string} and the age {string}',
  function (this: AgeWorld, label: string, source: string, age: string) {
    assert.deepEqual(factRow(this, 'Verified'), ['Verified', label, `Source: ${source}`, age])
  },
)

Then(
  'the step detail lists that fact with the source {string} and the age {string}',
  function (this: AgeWorld, source: string, age: string) {
    assert.deepEqual(factRow(this, 'Verified'), ['Verified', this.factLabel, `Source: ${source}`, age])
  },
)

Then('the step detail lists that fact with a Declared badge and no age', function (this: AgeWorld) {
  assert.deepEqual(factRow(this, 'Declared'), ['Declared', this.factLabel, 'Source: decisions.jsonl'])
})

Then('the step detail shows the age {string}', function (this: AgeWorld, age: string) {
  assert.equal(factRow(this, 'Verified')[3], age)
})

Then(
  'the step detail shows the label {string} unchanged and the age {string} as a separate part',
  function (this: AgeWorld, label: string, age: string) {
    const row = factRow(this, 'Verified')
    assert.deepEqual([row[1], row[3]], [label, age])
  },
)
