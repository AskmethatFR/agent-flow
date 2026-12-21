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

import '../steps/panel-desktop-display.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs the selected scenarios through cucumber and checks the scenario ran and passed.
const runScenarios = (name: string, scenario: string, selectors: readonly string[]): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-desktop-display-${name}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', ...selectors], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-desktop-display step definitions', () => {
  it('registers_the_scenario_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(2)
  })
})

describe('panel-desktop-display T1 plan', () => {
  it('wide_steps_one_row_plan_order_title_status_time_current_once', () => {
    runScenarios('s1', 'S1', ['--tags', '@feature:panel-desktop-display and @scenario:S1'])
  }, 30_000)
})
