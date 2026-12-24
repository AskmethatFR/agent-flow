import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@cucumber/cucumber', () => ({ After: () => {}, Before: () => {}, Given: () => {}, Then: () => {}, When: () => {} }))
vi.mock('../support/panel-host', () => ({}))

import '../steps/step-contradicted-claim.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

describe('step-contradicted-claim scenarios', () => {
  it('feature_latest_run_rules_through_daemon_and_panel', () => {
    const reportPath = join(repoRoot, 'reports', 'cucumber', 'step-contradicted-claim.json')
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:step-contradicted-claim'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"name": "@scenario:S2"')
    expect(report).toContain('"name": "@scenario:S3"')
    expect(report).toContain('"name": "@scenario:S4"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)

  it('feature_row_mark_through_daemon_and_panel', () => {
    const reportPath = join(repoRoot, 'reports', 'cucumber', 'step-contradicted-claim-row.json')
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:step-contradicted-claim and @scenario:S5'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('"name": "@scenario:S5"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
})
