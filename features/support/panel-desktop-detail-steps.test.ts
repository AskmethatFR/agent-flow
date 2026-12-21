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

import '../steps/panel-desktop-detail.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

describe('panel-desktop-detail step definitions', () => {
  it('registers_the_detail_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(2)
  })
})

describe('panel-desktop-display T4 plan', () => {
  it('wide_selected_step_detail_in_detail_column_row_holds_no_detail', () => {
    const reportPath = join(repoRoot, 'reports', 'cucumber', 'panel-desktop-detail-s2.json')
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:panel-desktop-display and @scenario:S2'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    expect(readFileSync(reportPath, 'utf8')).toContain('"name": "@scenario:S2"')
  }, 30_000)
})
