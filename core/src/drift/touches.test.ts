import { describe, expect, it } from 'vitest'
import { touchesOf } from './touches'

const noSection = { refused: 'has no Touches section' }
const notBackticked = { refused: 'has a Touches entry that is not a backticked path' }

describe('touchesOf', () => {
  it('returns the backticked path of each bullet of the Touches section, trailing prose ignored', () => {
    const body = [
      '## Goal',
      '- `not/this.ts`',
      '## Touches',
      '- `core/src/drift/**`',
      '* `features/phase-5/drift-approval.feature` (the new scenarios)',
      '',
      '## Blocked by',
      '- `not/that.ts`',
    ].join('\n')

    expect(touchesOf(body)).toEqual({ paths: ['core/src/drift/**', 'features/phase-5/drift-approval.feature'] })
  })

  it.each<[string, string, string[]]>([
    ['CRLF line ends', '## Touches\r\n- `a.ts`\r\n- `b.ts`\r\n', ['a.ts', 'b.ts']],
    ['trailing spaces after the heading', '## Touches  \n- `a.ts`', ['a.ts']],
    ['a lower heading ends the section', '## Touches\n- `a.ts`\n### Notes\n- `b.ts`', ['a.ts']],
    ['a bullet after the next heading is not checked', '## Touches\n- `a.ts`\n## Blocked by\n- none', ['a.ts']],
    ['an empty backtick span is kept for the validator', '## Touches\n- ``', ['']],
    ['a line that is not a bullet', '## Touches\nsee `a.ts`\n-`b.ts`\n-\n**c.ts**\n  - `e.ts`\n- `d.ts`', ['d.ts']],
    ['the level-3 heading an issue form renders', '### Goal\nx\n\n### Touches\n\n- `a.ts`\n\n### Blocked by\n- `b.ts`', ['a.ts']],
    ['a bullet marker inside the line', '## Touches\nsee - `a.ts`\n- `b.ts`', ['b.ts']],
    ['an empty Touches section', '## Touches\n\n## Blocked by', []],
  ])('%s', (_case, body, paths) => {
    expect(touchesOf(body)).toEqual({ paths })
  })

  it.each<[string, string]>([
    ['no heading at all', '- `a.ts`\n- `b.ts`'],
    ['other headings only', '## Goal\n- `a.ts`\n#### Touches\n- `b.ts`\n## Touches list\n- `c.ts`'],
    ['an empty body', ''],
  ])('refuses a body with no Touches section: %s', (_case, body) => {
    expect(touchesOf(body)).toEqual(noSection)
  })

  it.each<[string, string]>([
    ['prose after a dash', '## Touches\n- `a.ts`\n- plugin manifest'],
    ['prose after a star', '## Touches\n* plugin manifest\n- `a.ts`'],
    ['a path without backticks', '## Touches\n- c.ts'],
    ['a backtick span after prose', '## Touches\n- see `a.ts`'],
    ['a bullet marker and backtick span after prose', '## Touches\n- see - `a.ts`'],
    ['an empty bullet', '## Touches\n- '],
  ])('refuses a Touches bullet that is not a backticked path: %s', (_case, body) => {
    expect(touchesOf(body)).toEqual(notBackticked)
  })
})
