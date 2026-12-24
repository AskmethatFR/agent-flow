import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@cucumber/cucumber', () => ({ After: () => {}, Given: () => {}, Then: () => {}, When: () => {} }))
vi.mock('../support/panel-host', () => ({}))

import '../steps/panel-mobile-summary.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const runScenarios = (name: string, scenario: string): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-mobile-summary-${name}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:panel-mobile-summary and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-mobile-summary scenarios', () => {
  it('compact_summary_shows_proven_status_and_attention', () => {
    runScenarios('s1', 'S1')
  }, 60_000)

  it('compact_summary_omits_unavailable_evidence_and_says_nothing_waiting', () => {
    runScenarios('s2', 'S2')
  }, 60_000)

  it('compact_summary_queue_keeps_order_overflow_and_two_step_answering', () => {
    runScenarios('s3', 'S3')
  }, 60_000)

  it('compact_summary_opens_full_plan_and_decisions', () => {
    runScenarios('s4', 'S4')
  }, 60_000)

  it('compact_typed_answer_survives_full_plan_and_back', () => {
    runScenarios('s5', 'S5')
  }, 60_000)
})
