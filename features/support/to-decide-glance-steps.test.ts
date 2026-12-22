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
vi.mock('../support/panel-host.ts', () => ({
  openPanel: async () => {},
  stepOf: () => ({}),
  writePlan: () => {},
  writeRequests: () => {},
  writeResponses: () => {},
}))

import '../steps/to-decide-glance.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs one scenario of the feature through cucumber and checks it ran and passed.
const runScenario = (scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `to-decide-glance-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:to-decide-glance and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('to-decide-glance step definitions', () => {
  it('registers_the_to_decide_glance_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(11)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(11)
  })
})

describe('to-decide-glance scenarios', () => {
  it.each(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11'])('to_decide_glance_scenario_%s_passes', (scenario) => {
    runScenario(scenario)
  }, 30_000)
})
