import { isPathFilter } from './vitest-command'

// The command is untrusted text, accepted only when it is, whole, `[npx ]stryker run --mutate <files>`
// (docs/technical/decisions/verified-facts.md S16, #131): <files> a comma-separated list of path
// filters, no glob, no line range. Ruling G1: only a scoped --mutate run counts. Any other flag, a
// reporter or a config file included, refuses the command, so the report is the JSON reporter's
// default path.
export function isStrykerCommand(command: unknown): boolean {
  if (typeof command !== 'string') return false
  const tokens = command.split(' ')
  const [name, subcommand, flag, files, ...rest] = tokens[0] === 'npx' ? tokens.slice(1) : tokens
  return (
    name === 'stryker' &&
    subcommand === 'run' &&
    flag === '--mutate' &&
    rest.length === 0 &&
    files !== undefined &&
    files.split(',').every(isPathFilter)
  )
}
