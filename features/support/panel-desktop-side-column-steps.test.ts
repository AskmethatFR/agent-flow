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

import '../steps/panel-desktop-side-column.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Runs the selected scenarios through cucumber and checks the scenario ran and passed.
const runScenarios = (name: string, scenario: string, selectors: readonly string[]): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-desktop-side-column-${name}.json`)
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

describe('panel-desktop-side-column step definitions', () => {
  it('registers_the_side_column_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(2)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(2)
  })
})

describe('panel-desktop-display T2 plan', () => {
  it('wide_to_decide_side_column_snapshot_order_omitted_last', () => {
    runScenarios('s3', 'S3', ['--tags', '@feature:panel-desktop-display and @scenario:S3'])
  }, 30_000)

  it('wide_three_issue_cards_in_a_row_issue_title_attention', () => {
    runScenarios('s4', 'S4', ['--tags', '@feature:panel-desktop-display and @scenario:S4'])
  }, 30_000)
})
