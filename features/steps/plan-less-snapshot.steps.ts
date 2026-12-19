import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Given, Then } from '@cucumber/cucumber'
import type { PanelWorld } from '../support/panel-host.ts'

Given('the snapshot of the current worktree has no steps and no error', function (this: PanelWorld): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'plan-less-snapshot-')))
  mkdirSync(join(this.root, '.agent-flow'))
})

Then('the panel shows {string} and no {string}', function (this: PanelWorld, shown: string, hidden: string): void {
  assert.ok(this.texts.includes(shown), `missing ${shown} in ${JSON.stringify(this.texts)}`)
  assert.ok(!this.texts.includes(hidden), `unexpected ${hidden} in ${JSON.stringify(this.texts)}`)
})
