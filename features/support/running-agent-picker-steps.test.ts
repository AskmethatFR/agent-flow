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
vi.mock('../support/panel-host', () => ({ openedPanel: async () => {} }))

import '../steps/running-agent-picker.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const reportPath = join(repoRoot, 'reports', 'cucumber', 'running-agent-picker.json')
const evidenceRunStarted = Date.now()

describe('running-agent-picker step definitions', () => {
  it('registers the scenario Given, When and Then steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(4)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(5)
  })
})

describe('running-agent-picker cucumber evidence', () => {
  beforeAll(() => {
    mkdirSync(dirname(reportPath), { recursive: true })
    rmSync(reportPath, { force: true })
    const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', '@feature:running-agent-picker'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
    })
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  }, 30_000)

  it('writes fresh passing evidence for S1', () => {
    expect(existsSync(reportPath)).toBe(true)
    expect(statSync(reportPath).mtimeMs).toBeGreaterThanOrEqual(evidenceRunStarted)
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('"name": "@feature:running-agent-picker"')
    expect(report).toContain('"name": "@scenario:S1"')
    expect(report).toContain('"name": "@scenario:S2"')
    expect(report).toContain('"name": "@scenario:S3"')
    expect(report).toContain('"name": "@scenario:S4"')
  })
})
