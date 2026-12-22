import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

// Registration is stubbed here; the spawned Cucumber runs below exercise the real steps.
vi.mock('@cucumber/cucumber', () => ({ After: () => {}, Before: () => {}, Given: () => {}, Then: () => {}, When: () => {} }))
vi.mock('../support/panel-host', () => ({}))

import '../steps/decision-journal.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const runScenario = (scenario: string): string => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `decision-journal-${scenario}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:decision-journal and @scenario:${scenario}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  return readFileSync(reportPath, 'utf8')
}

describe('decision-journal scenarios', () => {
  it('shows_the_tag_label_of_each_kind', () => {
    const report = runScenario('S1')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('draws_the_four_kind_tags_with_pairwise_different_styles', () => {
    const report = runScenario('S2')
    expect(report).toContain('"name": "@scenario:S2"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('shows_the_role_text_right_after_the_kind_tag', () => {
    const report = runScenario('S3')
    expect(report).toContain('"name": "@scenario:S3"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('shows_the_entry_local_time', () => {
    const report = runScenario('S4')
    expect(report).toContain('"name": "@scenario:S4"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('lists_an_entry_with_an_unreadable_time_without_time', () => {
    const report = runScenario('S5')
    expect(report).toContain('"name": "@scenario:S5"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('shows_no_time_without_a_host_offset', () => {
    const report = runScenario('S6')
    expect(report).toContain('"name": "@scenario:S6"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('shows_the_model_that_logged_the_entry', () => {
    const report = runScenario('S7')
    expect(report).toContain('"name": "@scenario:S7"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('shows_no_model_or_placeholder_when_the_entry_names_none', () => {
    const report = runScenario('S8')
    expect(report).toContain('"name": "@scenario:S8"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
  it('says_no_decisions_yet_for_a_step_without_decisions', () => {
    const report = runScenario('S9')
    expect(report).toContain('"name": "@scenario:S9"')
    expect(report).toContain('"status": "passed"')
  }, 120_000)
})
