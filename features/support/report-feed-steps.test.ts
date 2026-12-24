import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

// Registration is stubbed here; the spawned Cucumber runs below exercise the real steps.
vi.mock('@cucumber/cucumber', () => ({ After: () => {}, Before: () => {}, Given: () => {}, Then: () => {}, When: () => {} }))

import '../steps/report-feed.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// The scenarios whose verified fact carries its age (#381).
describe('report-feed scenarios', () => {
  it.each(['S1', 'S7', 'S8'])('passes %s', (scenario) => {
    const reportPath = join(repoRoot, 'reports', 'cucumber', `report-feed-${scenario}.json`)
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:report-feed and @scenario:${scenario}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain(`"name": "@scenario:${scenario}"`)
    expect(report).toContain('"status": "passed"')
  }, 120_000)
})
