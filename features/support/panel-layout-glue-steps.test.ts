import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

// Step definitions register at import time, which needs a cucumber run; stub the registry to load them here.
vi.mock('@cucumber/cucumber', () => ({ After: () => {}, Before: () => {}, Given: () => {}, Then: () => {}, When: () => {} }))

// The panel host renders the React Native panel; loading the step files needs none of it.
vi.mock('../support/panel-host', () => ({}))

// The step files of the panel features that read the step rows, the step detail or the To decide rows.
import '../steps/agent-state.steps'
import '../steps/answer-request.steps'
import '../steps/decisions-per-step.steps'
import '../steps/drift-approval.steps'
import '../steps/facts-display.steps'
import '../steps/out-of-scope.steps'
import '../steps/plan-rail.steps'
import '../steps/proposed-step-drift.steps'
import '../steps/scenario-drift.steps'
import '../steps/to-decide-queue.steps'
import '../steps/unreadable-git.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const features = [
  'phase-2/agent-state',
  'phase-2/decisions-per-step',
  'phase-2/plan-rail',
  'phase-3/facts-display',
  'phase-4/answer-request',
  'phase-4/to-decide-queue',
  'phase-5/drift-approval',
  'phase-5/out-of-scope',
  'phase-5/proposed-step-drift',
  'phase-5/scenario-drift',
  'phase-5/unreadable-git',
] as const

describe('panel layout glue', () => {
  it.each(features)('panel_feature_%s_passes', (feature) => {
    const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-layout-glue-${feature.replace('/', '-')}.json`)
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    // A path argument adds to the configured paths and runs every feature; the feature tag selects this one.
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', `@feature:${feature.split('/')[1]}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    expect(readFileSync(reportPath, 'utf8')).toContain('"status": "passed"')
  }, 120_000)
})
