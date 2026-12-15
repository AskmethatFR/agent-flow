import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import config from '../../vitest.config'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

const reporters = (): unknown[] => {
  const configured = config.test?.reporters
  return Array.isArray(configured) ? configured : []
}

const jsonOptions = () => {
  const entry = reporters().find((item) => Array.isArray(item) && item[0] === 'json')
  return Array.isArray(entry) ? (entry[1] as { outputFile?: string }) : undefined
}

// #262 S1/S2: the tool configuration writes the report at the fixed path, so the grammar accepts the
// plain form; the default reporter stays beside it so a human running `npm test` still sees results.
describe('vitest config', () => {
  it('writes the report at the fixed path the capture hook reads', () => {
    expect(jsonOptions()?.outputFile).toBe('reports/vitest/vitest.json')
  })

  it('keeps the default reporter beside the json one', () => {
    expect(reporters()).toContain('default')
  })

  it('keeps the report path relative to the repo root the hook resolves', () => {
    expect(jsonOptions()?.outputFile?.startsWith('/')).toBe(false)
    expect(repoRoot.endsWith('/')).toBe(true)
  })
})
