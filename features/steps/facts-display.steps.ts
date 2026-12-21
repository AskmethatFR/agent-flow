import assert from 'node:assert/strict'
import { Given, Then, When } from '@cucumber/cucumber'
import { openPanelOnReply, selectStep } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

const stepTitle = 'Design'
// The step row is pressed by its title; the status is a text of its own.
const stepRow = (): string => stepTitle

type Fact = { origin: 'verified' | 'declared'; source: string; label: string }

const snapshotWithFacts = (facts: readonly Fact[], status = 'todo', ranTool = false): unknown => ({
  kind: 'snapshot',
  snapshot: {
    issue: '#113',
    title: 'Step detail',
    steps: [
      {
        id: 's1',
        title: stepTitle,
        role: 'dev-a',
        status,
        origin: 'planned',
        timeSpent: null,
        decisions: [],
        omittedDecisions: 0,
        facts,
        omittedFacts: 0,
        ranTool,
      },
    ],
    currentStepId: null,
    currentAgent: null,
    ci: null,
    unattachedFacts: [],
    omittedUnattachedFacts: 0,
    queue: [],
    omittedRequests: 0,
    requestsUnreadable: false,
    errors: [],
  },
})

const factLines = (world: PanelWorld, badge: string, label: string, source: string): number => {
  const start = world.texts.indexOf(badge)
  assert.ok(start >= 0, `"${badge}" not in ${JSON.stringify(world.texts)}`)
  assert.deepEqual(world.texts.slice(start, start + 3), [badge, label, `Source: ${source}`])
  return start
}

Given(
  'a step whose snapshot lists the verified fact {string} from {string} then the declared fact {string} from {string}',
  function (this: PanelWorld, verifiedLabel: string, verifiedSource: string, declaredLabel: string, declaredSource: string) {
    this.expectedStep = stepRow()
    this.snapshotReply = snapshotWithFacts([
      { origin: 'verified', source: verifiedSource, label: verifiedLabel },
      { origin: 'declared', source: declaredSource, label: declaredLabel },
    ])
  },
)

Given('a step with status {string} whose snapshot lists no fact and that ran no tool', function (this: PanelWorld, status: string) {
  this.expectedStep = stepRow()
  this.snapshotReply = snapshotWithFacts([], status)
})

Given('a completed step whose snapshot lists no fact and that ran no tool', function (this: PanelWorld) {
  this.expectedStep = stepRow()
  this.snapshotReply = snapshotWithFacts([], 'done')
})

Given(
  'a completed step whose snapshot lists the declared fact {string} from {string} and that ran no tool',
  function (this: PanelWorld, label: string, source: string) {
    this.expectedStep = stepRow()
    this.snapshotReply = snapshotWithFacts([{ origin: 'declared', source, label }], 'done')
  },
)

Given(
  'a completed step whose snapshot lists the verified fact {string} from {string} and that ran a tool',
  function (this: PanelWorld, label: string, source: string) {
    this.expectedStep = stepRow()
    this.snapshotReply = snapshotWithFacts([{ origin: 'verified', source, label }], 'done', true)
  },
)

Given('a completed step whose snapshot lists no fact and that ran a tool', function (this: PanelWorld) {
  this.expectedStep = stepRow()
  this.snapshotReply = snapshotWithFacts([], 'done', true)
})

When('I open the detail of that step', async function (this: PanelWorld) {
  await openPanelOnReply(this, this.snapshotReply)
  await selectStep(this, this.expectedStep)
})

Then(
  'the step detail lists {string} with a Verified badge and the source {string}',
  function (this: PanelWorld, label: string, source: string) {
    factLines(this, 'Verified', label, source)
  },
)

Then(
  'the step detail lists {string} with a Declared badge and the source {string}, after the first',
  function (this: PanelWorld, label: string, source: string) {
    assert.ok(factLines(this, 'Declared', label, source) > this.texts.indexOf('Verified'), JSON.stringify(this.texts))
  },
)

Then(
  'the step detail shows the labels {string} and {string} unchanged, with no text added',
  function (this: PanelWorld, verifiedLabel: string, declaredLabel: string) {
    assert.deepEqual(
      this.texts.filter((text) => text.toLowerCase().includes(verifiedLabel.toLowerCase()) || text.toLowerCase().includes(declaredLabel.toLowerCase())),
      [verifiedLabel, declaredLabel],
    )
  },
)

Then(
  'the step detail shows no Verified badge, no Declared badge, no source line and no statement about tools',
  function (this: PanelWorld) {
    assert.deepEqual(
      this.texts.filter(
        (text) =>
          text === 'Verified' ||
          text === 'Declared' ||
          text.startsWith('Source:') ||
          text === 'No test or mutation tool ran in this step, so it has no verified fact.',
      ),
      [],
    )
  },
)

Then('the step detail says it ran no test or mutation tool', function (this: PanelWorld) {
  assert.ok(
    this.texts.includes('No test or mutation tool ran in this step, so it has no verified fact.'),
    JSON.stringify(this.texts),
  )
})

Then('the step detail does not say it ran no test or mutation tool', function (this: PanelWorld) {
  assert.equal(
    this.texts.includes('No test or mutation tool ran in this step, so it has no verified fact.'),
    false,
    JSON.stringify(this.texts),
  )
})

Then(
  'the step detail lists the declared fact {string} from {string} before saying it ran no test or mutation tool',
  function (this: PanelWorld, label: string, source: string) {
    const start = factLines(this, 'Declared', label, source)
    assert.deepEqual(
      this.texts.slice(start, start + 4),
      ['Declared', label, `Source: ${source}`, 'No test or mutation tool ran in this step, so it has no verified fact.'],
      JSON.stringify(this.texts),
    )
  },
)

Then('the step detail shows no Verified badge', function (this: PanelWorld) {
  assert.equal(this.texts.includes('Verified'), false, JSON.stringify(this.texts))
})
