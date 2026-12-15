import { isPathFilter } from './vitest-command'

// The command is untrusted text, accepted only when it matches, whole, the closed grammar below
// (docs/technical/decisions/verified-facts.md S16, #131): `[npx ]cucumber-js`, then in any order
// the fixed `--format json:reports/cucumber/cucumber.json` at most once, path filters, and
// `--tags <tag>` pairs. Split on single spaces only, as the vitest grammar is. A tag is one `@` tag,
// never an expression: `not`, `or` and parentheses need quotes, which are shell syntax.
// The flag is not required: the tool configuration writes the report at the fixed path (#262, S3).
const format = 'json:reports/cucumber/cucumber.json'

const tag = /^@[A-Za-z0-9_][A-Za-z0-9_:.-]{0,63}$/

const atMostOnce = (tokens: readonly string[], flag: string): boolean => tokens.filter((token) => token === flag).length <= 1

// A flag takes its value, which leaves the scan one token further on: `undefined` is no value, so a
// missing one refuses. A path filter takes nothing and leaves the scan alone.
const consumed = (token: string | undefined, rest: readonly string[]): number | undefined => {
  if (token === undefined) return 0
  if (token === '--format') return rest[0] === format ? 2 : undefined
  if (token === '--tags') return tag.test(rest[0] as string) ? 2 : undefined
  return isPathFilter(token) ? 1 : undefined
}

const matches = (tokens: readonly string[]): boolean => {
  const step = consumed(tokens[0], tokens.slice(1))
  return step !== undefined && (tokens.length === step || matches(tokens.slice(step)))
}

export function isCucumberCommand(command: unknown): boolean {
  if (typeof command !== 'string') return false
  const tokens = command.split(' ')
  const [name, ...options] = tokens[0] === 'npx' ? tokens.slice(1) : tokens
  if (name !== 'cucumber-js') return false
  return atMostOnce(options, '--format') && matches(options)
}
