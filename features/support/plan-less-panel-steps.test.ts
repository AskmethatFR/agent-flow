import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

// Step definitions register at import time, which needs a cucumber run; stub the registry to load them here.
vi.mock('@cucumber/cucumber', () => ({
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

// The panel host renders the React Native panel; the registration check needs none of it.
vi.mock('../support/panel-host', () => ({}))

import '../steps/plan-less-panel.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs one scenario of the feature through cucumber and checks it ran and passed.
const runScenario = (scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `plan-less-panel-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:plan-less-panel and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('plan-less-panel step definitions', () => {
  it('registers_the_plan_less_panel_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(6)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(6)
  })
})

describe('plan-less-panel scenarios', () => {
  it('plan_less_waiting_request_shows_with_no_steps_row', () => {
    runScenario('S2')
  }, 30_000)

  it('plan_less_plan_error_still_shows', () => {
    runScenario('S3')
  }, 30_000)

  it('plan_less_observed_steps_show_without_nothing_to_decide', () => {
    runScenario('S5')
  }, 30_000)

  it('plan_less_empty_snapshot_shows_only_no_steps_yet', () => {
    runScenario('S1')
  }, 30_000)

  it('plan_less_unreadable_requests_keep_the_to_decide_card', () => {
    runScenario('S4')
  }, 30_000)

  it('planned_empty_queue_keeps_nothing_to_decide', () => {
    runScenario('S6')
  }, 30_000)
})
