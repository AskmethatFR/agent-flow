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

import '../steps/panel-desktop-layout.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs one scenario of the feature through cucumber and checks it ran and passed.
const runScenario = (scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-desktop-layout-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:panel-desktop-display and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-desktop-layout step definitions', () => {
  it('registers_the_layout_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(2)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(7)
  })
})

describe('panel-desktop-display layout rulings', () => {
  it('step_title_and_status_two_texts_blank_title_untitled', () => {
    runScenario('S7')
  }, 30_000)

  it('wide_opens_on_the_current_step_detail', () => {
    runScenario('S8')
  }, 30_000)

  it('wide_press_selects_the_other_step_instead', () => {
    runScenario('S9')
  }, 30_000)

  it('compact_shows_no_step_detail_until_a_press', () => {
    runScenario('S10')
  }, 30_000)

  it('wide_steps_row_on_top_detail_and_to_decide_below', () => {
    runScenario('S11')
  }, 30_000)
})
