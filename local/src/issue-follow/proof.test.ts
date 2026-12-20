import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { baselineOf, baselineVerdictOf, runProofCommand } from './proof'

const ok = { ok: true, field: null, reason: null }
const usage = 'usage: standalone-real-issue-proof <launch|refresh|done|baseline> <root> <evidenceDir> [now]\n'
const now = '2026-12-20T10:00:00.000Z'
const roots: string[] = []

const checkout = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'issue-follow-proof-')))
  roots.push(root)
  mkdirSync(join(root, 'core', 'schemas'), { recursive: true })
  writeFileSync(join(root, 'core', 'schemas', 'plan.schema.json'), '{"$id":"urn:agent-flow:schema:plan:1"}\n')
  return root
}

const run = async (args: readonly string[]) => {
  let stdout = ''
  let stderr = ''
  const status = await runProofCommand(
    args,
    (text) => {
      stdout += text
    },
    (text) => {
      stderr += text
    },
  )
  return { status, stdout, stderr }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('issue-follow proof command', () => {
  it('refuses_a_wrong_command_line_with_usage', async () => {
    const root = checkout()
    for (const args of [[], ['done', root], ['observe', root, 'evidence'], ['done', root, 'evidence', 'not-an-instant']]) {
      expect(await run(args)).toEqual({ status: 2, stdout: '', stderr: usage })
    }
  })

  it('baseline_command_records_core_hashes_and_compares_them', async () => {
    const root = checkout()
    const evidence = join(root, 'evidence')

    const first = await run(['baseline', root, evidence, now])

    expect(first).toEqual({ status: 0, stdout: `${JSON.stringify(ok)}\n`, stderr: '' })
    const recorded = baselineOf(root)
    expect(baselineVerdictOf(recorded, baselineOf(root))).toEqual(ok)
    writeFileSync(join(root, 'core', 'schemas', 'plan.schema.json'), '{"$id":"other"}\n')
    expect(baselineVerdictOf(recorded, baselineOf(root))).toEqual({
      ok: false,
      field: 'core/schemas/plan.schema.json',
      reason: 'changed',
    })
  })
})
