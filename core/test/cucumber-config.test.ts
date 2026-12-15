import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
// cucumber.js is plain JavaScript outside the `allowJs` include of tsconfig.base.json, so the test
// reads its source the way stryker-config.test.ts reads its json one: at the file the tool loads.
const source = readFileSync(`${repoRoot}cucumber.js`, 'utf8')

const formatLine = (): string => {
  const match = /^\s*format:\s*\[([^\]]*)\]/m.exec(source)
  return match?.[1] ?? ''
}

const formats = (): unknown[] =>
  formatLine()
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map((entry) => entry.replace(/^'(.*)'$/, '$1'))

// #262 S3: the tool configuration writes the report at the fixed path, so the grammar accepts the
// plain form; the human formatter stays beside it so a human running `npx cucumber-js` still sees
// results. A target-less format goes to stdout and a targeted one becomes a file entry
// (@cucumber/cucumber lib/api/convert_configuration.js:39-51).
describe('cucumber config', () => {
  it('writes the report at the fixed path the capture hook reads', () => {
    expect(formats()).toContain('json:reports/cucumber/cucumber.json')
  })

  it('keeps the human formatter beside the json one', () => {
    expect(formats()).toContain('progress')
  })
})
