import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

vi.mock('@cucumber/cucumber', () => ({
  After: () => {},
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
}))

vi.mock('../support/panel-host', () => ({ stepOf: () => ({}), writePlan: () => {} }))

import '../steps/issue-header-and-step-progress.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const reportPath = join(repoRoot, 'reports', 'cucumber', 'issue-header-and-step-progress.json')
const evidenceRunStarted = Date.now()

describe('issue-header-and-step-progress step definitions', () => {
  it('registers the scenario Given and Then steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(6)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(7)
  })
})

describe('issue-header-and-step-progress cucumber evidence', () => {
  beforeAll(() => {
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:issue-header-and-step-progress'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  }, 30_000)

  it('writes fresh passing evidence for S1, S2 and S6', () => {
    expect(existsSync(reportPath)).toBe(true)
    expect(statSync(reportPath).mtimeMs).toBeGreaterThanOrEqual(evidenceRunStarted)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('"name": "@feature:issue-header-and-step-progress"')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"name": "@scenario:S2"')
    expect(report).toContain('"name": "@scenario:S3"')
    expect(report).toContain('"name": "@scenario:S4"')
    expect(report).toContain('"name": "@scenario:S5"')
    expect(report).toContain('"name": "@scenario:S6"')
    expect(report).toContain('"status": "passed"')
  })
})
