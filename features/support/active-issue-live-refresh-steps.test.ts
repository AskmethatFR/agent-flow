import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

// Step definitions register at import time, which needs a cucumber run; stub the registry to load them here.
vi.mock('@cucumber/cucumber', () => ({
  After: (pattern: unknown) => registered.push(`After ${String(pattern)}`),
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

// The panel host renders the React Native panel; the registration check needs none of it.
vi.mock('../support/panel-host', () => ({ openPanel: async () => {}, pushWorkspaceChange: async () => {} }))

import '../steps/active-issue-live-refresh.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const reportPath = join(repoRoot, 'reports', 'cucumber', 'active-issue-live-refresh.json')
const evidenceRunStarted = Date.now()

describe('active-issue-live-refresh step definitions', () => {
  it('registers the scenario Given, When and Then steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(4)
  })
})

describe('active-issue-live-refresh cucumber evidence', () => {
  beforeAll(() => {
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:active-issue-live-refresh'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  }, 30_000)

  it('writes fresh passing evidence for S1 and S2', () => {
    expect(existsSync(reportPath)).toBe(true)
    expect(statSync(reportPath).mtimeMs).toBeGreaterThanOrEqual(evidenceRunStarted)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('"name": "@feature:active-issue-live-refresh"')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"name": "@scenario:S2"')
    expect(report).toContain('"name": "@scenario:S3"')
  })
})

describe('active-issue-live-refresh T3 plan', () => {
  it('a_push_refresh_after_expiry_removes_an_issue_whose_every_plan_step_is_done', () => {
    const s4ReportPath = join(repoRoot, 'reports', 'cucumber', 'active-issue-live-refresh-s4.json')
    mkdirSync(dirname(s4ReportPath), { recursive: true })
    rmSync(s4ReportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:active-issue-live-refresh', '--tags', '@scenario:S4'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: s4ReportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    expect(existsSync(s4ReportPath)).toBe(true)
    const report = readFileSync(s4ReportPath, 'utf8')
    expect(report).toContain('"name": "@scenario:S4"')
  }, 30_000)

  it('registers_the_live_refresh_steps_and_produces_fresh_cucumber_evidence_for_s1_to_s4', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(4)
    const planReportPath = join(repoRoot, 'reports', 'cucumber', 'active-issue-live-refresh-t3.json')
    const planEvidenceRunStarted = Date.now()
    mkdirSync(dirname(planReportPath), { recursive: true })
    rmSync(planReportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:active-issue-live-refresh'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: planReportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
    expect(existsSync(planReportPath)).toBe(true)
    expect(statSync(planReportPath).mtimeMs).toBeGreaterThanOrEqual(planEvidenceRunStarted)
    const report = readFileSync(planReportPath, 'utf8')
    expect(report).toContain('"name": "@feature:active-issue-live-refresh"')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"name": "@scenario:S2"')
    expect(report).toContain('"name": "@scenario:S3"')
    expect(report).toContain('"name": "@scenario:S4"')
  }, 30_000)
})
