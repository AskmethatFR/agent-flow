import { isPathFilter } from './vitest-command'

// The command is untrusted text, accepted only when it matches, whole, the closed grammar below
// (docs/technical/decisions/verified-facts.md S16, #131): `[npx ]cucumber-js`, then in any order the
// fixed `--format json:reports/cucumber/cucumber.json` exactly once, path filters, and `--tags <tag>`
// pairs. Split on single spaces only, as the vitest grammar is. A tag is one `@` tag, never an
// expression: `not`, `or` and parentheses need quotes, which are shell syntax.
const format = 'json:reports/cucumber/cucumber.json'

const tag = /^@[A-Za-z0-9_][A-Za-z0-9_:.-]{0,63}$/

export function isCucumberCommand(command: unknown): boolean {
  if (typeof command !== 'string') return false
  const tokens = command.split(' ')
  const [name, ...options] = tokens[0] === 'npx' ? tokens.slice(1) : tokens
  if (name !== 'cucumber-js') return false
  let formats = 0
  while (options.length > 0) {
    const token = options.shift() as string
    if (token === '--format') {
      if (options.shift() !== format) return false
      formats += 1
    } else if (token === '--tags') {
      // A missing value reads as "undefined", which is no tag.
      if (!tag.test(options.shift() as string)) return false
    } else if (!isPathFilter(token)) return false
  }
  return formats === 1
}
