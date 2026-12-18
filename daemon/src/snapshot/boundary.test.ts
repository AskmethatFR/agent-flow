import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const daemonSource = join(fileURLToPath(new URL('.', import.meta.url)), '..')

const productionFiles = readdirSync(daemonSource, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'))
  .map((path) => ({ path, text: readFileSync(join(daemonSource, path), 'utf8') }))

// drift: the answer RPC routes a drift id's answer to the daemon's answer record (drift-approval.md).
const allowedImport = /^(\.{1,2}\/.*|node:.+|@agent-flow\/core\/(snapshot|contracts|agent-state|drift|active-issues)|zod)$/

const businessTokens = [
  'Date.parse',
  '.getTime(',
  '.filter(',
  "'in_progress'",
  "'todo'",
  "'done'",
  'timeSpent',
  'currentStepId',
  'JSON.parse',
  'passed',
  'surviving',
  'detected',
  'failedSuites',
  'attachment',
]

describe('daemon boundary', () => {
  it('scans the production files', () => {
    expect(productionFiles.map((file) => file.path)).toContain('snapshot/get-snapshot.ts')
  })

  it.each(productionFiles)('$path imports only core snapshot, contracts and agent-state, zod, node and relative modules', ({ text }) => {
    const imports = ts.preProcessFile(text, true, true).importedFiles.map((file) => file.fileName)
    expect(imports.filter((name) => !allowedImport.test(name))).toEqual([])
  })

  it.each(productionFiles)('$path holds no business rule', ({ text }) => {
    expect(businessTokens.filter((token) => text.includes(token))).toEqual([])
  })
})
