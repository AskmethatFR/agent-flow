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
}))

// The panel host renders the React Native panel; the registration check needs none of it.
vi.mock('../support/panel-host.ts', () => ({
  stepOf: () => ({}),
  writePlan: () => {},
  writeRequests: () => {},
}))

import '../steps/panel-verdict.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs one scenario of the feature through cucumber and checks it ran and passed.
const runScenario = (scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-verdict-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:panel-verdict and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-verdict step definitions', () => {
  it('registers_the_panel_verdict_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(3)
  })
})

describe('panel-verdict scenarios', () => {
  it.each(['S1', 'S2', 'S3', 'S4'])('panel_verdict_scenario_%s_passes', (scenario) => {
    runScenario(scenario)
  }, 30_000)

  it('panel_verdict_scenario_S5_passes', () => {
    runScenario('S5')
  }, 30_000)

  it('panel_verdict_scenario_S6_passes', () => {
    runScenario('S6')
  }, 30_000)

  it('panel_verdict_scenario_S7_passes', () => {
    runScenario('S7')
  }, 30_000)

  it('panel_verdict_scenario_S8_passes', () => {
    runScenario('S8')
  }, 30_000)
})
