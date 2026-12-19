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

import '../steps/issue-attention.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const reportPath = join(repoRoot, 'reports', 'cucumber', 'issue-attention.json')
const evidenceRunStarted = Date.now()

describe('issue-attention step definitions', () => {
  it('registers the scenario Given, When, Then steps and cleanup', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('After '))).toHaveLength(1)
  })
})

describe('issue-attention cucumber evidence', () => {
  beforeAll(() => {
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:issue-attention'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  }, 30_000)

  it('writes fresh passing evidence for S1 and S4', () => {
    expect(existsSync(reportPath)).toBe(true)
    expect(statSync(reportPath).mtimeMs).toBeGreaterThanOrEqual(evidenceRunStarted)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('"name": "@feature:issue-attention"')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"name": "@scenario:S4"')
  })
})
