import { describe, expect, it } from 'vitest'
import { isStrykerCommand } from './stryker-command'

const fixed = 'stryker run --mutate core/src/snapshot/mutation-report.ts'

describe('isStrykerCommand', () => {
  it.each([
    ['one mutated file', fixed],
    ['one mutated file through npx', `npx ${fixed}`],
    ['two mutated files', 'stryker run --mutate core/src/a.ts,capture/shared/src/b.ts'],
    ['a mutated folder', 'npx stryker run --mutate core/src/snapshot'],
  ])('accepts %s', (_label, command) => {
    expect(isStrykerCommand(command)).toBe(true)
  })

  // Ruling G1: only a scoped --mutate run counts, so a run with no --mutate is refused whole.
  it.each<[string, unknown]>([
    ['no command', undefined],
    ['a number', 42],
    ['an empty command', ''],
    ['a whole-repo run', 'npx stryker run'],
    ['no run subcommand', 'npx stryker --mutate core/src/a.ts'],
    ['another subcommand', 'npx stryker init --mutate core/src/a.ts'],
    ['a mutate flag with no value', 'npx stryker run --mutate'],
    ['the mutate flag twice', `${fixed} --mutate core/src/b.ts`],
    ['the mutate value joined to its flag', 'stryker run --mutate=core/src/a.ts'],
    ['a short mutate flag', 'stryker run -m core/src/a.ts'],
    ['an empty file in the list', 'stryker run --mutate core/src/a.ts,,core/src/b.ts'],
    ['a trailing comma', 'stryker run --mutate core/src/a.ts,'],
    ['a glob', 'stryker run --mutate core/src/**/*.ts'],
    ['a negated glob', 'stryker run --mutate !core/src/a.ts'],
    ['a line range', 'stryker run --mutate core/src/a.ts:1-9'],
    ['a parent directory', 'stryker run --mutate core/../x.ts'],
    ['an absolute path', 'stryker run --mutate /etc/passwd'],
    ['a reporters override', `${fixed} --reporters json`],
    ['a json reporter file override', `${fixed} --jsonReporter.fileName x.json`],
    ['a configuration file', 'stryker run stryker.other.json --mutate core/src/a.ts'],
    ['a flag before the mutate flag', 'stryker run --concurrency 2 --mutate core/src/a.ts'],
    ['the npm script', 'npm run mutation -- --mutate core/src/a.ts'],
    ['a leading environment assignment', `NODE_OPTIONS=--require=x ${fixed}`],
    ['another runner', 'stryker-cli run --mutate core/src/a.ts'],
    ['an upper-case runner', 'STRYKER run --mutate core/src/a.ts'],
    ['npx twice', `npx npx ${fixed}`],
    ['an npx option', `npx -y ${fixed}`],
    ['a leading space', ` ${fixed}`],
    ['a trailing space', `${fixed} `],
    ['two spaces', 'stryker run  --mutate core/src/a.ts'],
    ['a chained command', `${fixed}; true`],
    ['a chained command after a space', `${fixed} && true`],
    ['a quoted file', "stryker run --mutate 'core/src/a.ts'"],
  ])('refuses %s', (_label, command) => {
    expect(isStrykerCommand(command)).toBe(false)
  })
})
