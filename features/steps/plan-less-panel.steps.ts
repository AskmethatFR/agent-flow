import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Given, Then } from '@cucumber/cucumber'
import { stepOf, writePlan } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

// A worktree with an empty .agent-flow directory: the daemon reads it as plan-less, with no request and no error.
const planLessWorktree = (world: PanelWorld): void => {
  world.root = realpathSync(mkdtempSync(join(tmpdir(), 'plan-less-panel-')))
  mkdirSync(join(world.root, '.agent-flow'))
}

Given(
  'the snapshot has no issue, no steps, no request and no error, and the layout is {word}',
  function (this: PanelWorld, layout: string): void {
    planLessWorktree(this)
    this.compact = layout === 'compact'
  },
)

// The requests file is a directory, so the daemon flags the requests unreadable.
Given(
  'the snapshot has no issue, no steps and no request, and the requests are flagged unreadable',
  function (this: PanelWorld): void {
    planLessWorktree(this)
    mkdirSync(join(this.root, '.agent-flow', 'requests.jsonl'))
  },
)

Given('the snapshot has issue {string} with steps and an empty queue', function (this: PanelWorld, issue: string): void {
  writePlan(this, { issue, title: 'Add login', steps: [stepOf('s1', 'Write tests'), stepOf('s2', 'Implement')] })
})

Then(
  'the panel shows {string} and no {string} heading and no {string}',
  function (this: PanelWorld, shown: string, heading: string, copy: string): void {
    assert.ok(this.texts.includes(shown), `missing ${shown} in ${JSON.stringify(this.texts)}`)
    assert.ok(!this.texts.includes(heading), `unexpected ${heading} in ${JSON.stringify(this.texts)}`)
    assert.ok(!this.texts.includes(copy), `unexpected ${copy} in ${JSON.stringify(this.texts)}`)
  },
)

Then('the panel shows {string} and {string}', function (this: PanelWorld, first: string, second: string): void {
  assert.ok(this.texts.includes(first) && this.texts.includes(second), JSON.stringify(this.texts))
})
