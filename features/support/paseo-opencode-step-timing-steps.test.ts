import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

// Step definitions register at import time, which needs a cucumber run; stub the registry to load them here.
vi.mock('@cucumber/cucumber', () => ({
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

// The panel host renders the React Native panel; the registration check needs none of it.
vi.mock('../support/panel-host', () => ({}))

import '../steps/paseo-opencode-step-timing.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs one scenario through cucumber, with the real plugin and panel, and checks it ran and passed.
const runScenario = (scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `paseo-opencode-step-timing-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:step-timing-opencode and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('paseo-opencode-step-timing step definitions', () => {
  it('registers the scenario When and Then steps', () => {
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(4)
  })
})

describe('paseo-opencode-step-timing scenarios', () => {
  it.each(['S5', 'S6', 'S7', 'S8'])('paseo_opencode_step_timing_scenario_%s_passes', (scenario) => {
    runScenario(scenario)
  }, 30_000)
})
