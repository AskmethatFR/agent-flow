import { readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@cucumber/cucumber', () => ({
  After: vi.fn(),
  Given: vi.fn(),
  Then: vi.fn(),
  When: vi.fn(),
}))

import { startPlainAgentRun } from '../steps/plain-agent-follow.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const semgrepConfig = readFileSync(join(repoRoot, '.semgrep.yml'), 'utf8')

describe('plain-agent-follow T6 plan', () => {
  it('git_status_clean', async () => {
    const run = await startPlainAgentRun()
    try {
      await run.end()
      expect(run.gitStatus()).toBe('')
      expect(semgrepConfig).toContain('id: "R4"')
      expect(semgrepConfig).toContain('message: "no worktree or launch-configuration writes"')
      expect(semgrepConfig).toContain('pattern: "`$FS.writeFileSync(...)`"')
      expect(semgrepConfig).toContain('include: ["daemon/src/snapshot/**"]')
    } finally {
      rmSync(run.root, { recursive: true, force: true })
    }
  }, 30_000)

  it('no_instruction_calls', async () => {
    const run = await startPlainAgentRun()
    try {
      await run.end()
      expect(run.instructionCalls()).toEqual([])
      expect(run.launchConfiguration()).toBe(run.launchBefore)
      expect(run.launchConfiguration()).not.toMatch(/agent-flow/i)
      expect(semgrepConfig).toContain('id: "R5"')
      expect(semgrepConfig).toContain('message: "no agent instruction from the plain-agent follow path"')
      expect(semgrepConfig).toContain('pattern: "`$AGENT.send(...)`"')
      expect(semgrepConfig).toContain('id: "R6"')
      expect(semgrepConfig).toContain('message: "no agent run instruction from the plain-agent follow path"')
      expect(semgrepConfig).toContain('pattern: "`$AGENT.run(...)`"')
    } finally {
      rmSync(run.root, { recursive: true, force: true })
    }
  }, 30_000)
})
