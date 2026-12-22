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
  stepOf: () => ({}),
}))

import '../steps/panel-queue-card.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs one scenario of the feature through cucumber and checks it ran and passed.
const runScenario = (scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-queue-card-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:panel-queue-card and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-queue-card step definitions', () => {
  it('registers_the_panel_queue_card_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(3)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(1)
  })
})

describe('panel-queue-card scenarios', () => {
  it.each(['S2', 'S3', 'S4'])('panel_queue_card_scenario_%s_passes', (scenario) => {
    runScenario(scenario)
  }, 30_000)
})
