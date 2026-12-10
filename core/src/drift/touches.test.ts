import { describe, expect, it } from 'vitest'
import { touchesOf } from './touches'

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

    expect(touchesOf(body)).toEqual(['core/src/drift/**', 'features/phase-5/drift-approval.feature'])
  })

  it.each<[string, string, string[]]>([
    ['CRLF line ends', '## Touches\r\n- `a.ts`\r\n- `b.ts`\r\n', ['a.ts', 'b.ts']],
    ['trailing spaces after the heading', '## Touches  \n- `a.ts`', ['a.ts']],
    ['a lower heading ends the section', '## Touches\n- `a.ts`\n### Notes\n- `b.ts`', ['a.ts']],
    ['an empty backtick span is kept for the validator', '## Touches\n- ``', ['']],
    ['a line that is not a bullet with a leading backtick span', '## Touches\nsee `a.ts`\n-`b.ts`\n- c.ts\n- `d.ts`', ['d.ts']],
    ['no Touches section', '## Goal\n- `a.ts`\n#### Touches\n- `b.ts`\n## Touches list\n- `c.ts`', []],
    ['the level-3 heading an issue form renders', '### Goal\nx\n\n### Touches\n\n- `a.ts`\n\n### Blocked by\n- `b.ts`', ['a.ts']],
    ['no Touches section, bullets before any heading', '- `a.ts`\n- `b.ts`', []],
    ['a bullet marker inside the line', '## Touches\nsee - `a.ts`\n- `b.ts`', ['b.ts']],
  ])('%s', (_case, body, paths) => {
    expect(touchesOf(body)).toEqual(paths)
  })
})
