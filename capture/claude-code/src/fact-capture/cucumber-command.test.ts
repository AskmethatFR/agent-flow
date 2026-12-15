import { describe, expect, it } from 'vitest'
import { isCucumberCommand } from './cucumber-command'

const format = '--format json:reports/cucumber/cucumber.json'
const fixed = `cucumber-js ${format}`

describe('isCucumberCommand', () => {
  it.each([
    ['the fixed form', fixed],
    ['the fixed form through npx', `npx ${fixed}`],
    ['a path filter', `${fixed} features/phase-3`],
    ['a feature file before the format', `cucumber-js features/phase-3/fact-capture.feature ${format}`],
    ['a tag', `${fixed} --tags @smoke`],
    ['a scenario tag', `${fixed} --tags @scenario:S1`],
    ['two tags and two paths', `npx cucumber-js features/a --tags @a ${format} --tags @feature:fact-capture features/b`],
    ['a 64-character tag', `${fixed} --tags @${'a'.repeat(64)}`],
    ['a tag of every allowed character', `${fixed} --tags @aAZz09_:.-`],
  ])('accepts %s', (_label, command) => {
    expect(isCucumberCommand(command)).toBe(true)
  })

  // The tool configuration writes the report at the fixed path, so the plain form is the one an agent
  // types (#262, S3). The flag stays accepted, at most once, and names the same file.
  it.each([
    ['the plain form', 'cucumber-js'],
    ['the plain form through npx', 'npx cucumber-js'],
    ['a plain path filter', 'npx cucumber-js features/phase-3'],
    ['a plain feature file', 'npx cucumber-js features/phase-3/fact-capture.feature'],
    ['a plain tag', 'npx cucumber-js --tags @smoke'],
    ['a plain scenario tag', 'npx cucumber-js --tags @scenario:S1'],
    ['a plain feature file and a tag', 'npx cucumber-js features/phase-3/fact-capture.feature --tags @smoke'],
    ['a plain run with the format alone', `npx cucumber-js ${format}`],
    ['a plain run with two tags and two paths', 'npx cucumber-js features/a --tags @a --tags @feature:fact-capture features/b'],
    ['a plain run with the format before a path', `npx cucumber-js ${format} features/phase-3`],
    ['a plain run with a tag before a path', 'cucumber-js --tags @smoke features/phase-3'],
  ])('accepts %s', (_label, command) => {
    expect(isCucumberCommand(command)).toBe(true)
  })

  it.each<[string, unknown]>([
    ['no command', undefined],
    ['a number', 42],
    ['an empty command', ''],
    ['the format twice', `${fixed} ${format}`],
    ['another format path', 'cucumber-js --format json:/tmp/cucumber.json'],
    ['another format next to the fixed one', `${fixed} --format progress`],
    ['the message format into the fixed path', 'cucumber-js --format message:reports/cucumber/cucumber.json'],
    ['the format joined to its flag', 'cucumber-js --format=json:reports/cucumber/cucumber.json'],
    ['a format flag with no value', 'cucumber-js --format'],
    ['the format value with no flag', 'cucumber-js json:reports/cucumber/cucumber.json'],
    ['a tag flag with no value', `${fixed} --tags`],
    ['a tag flag whose value is the format flag', 'cucumber-js --tags --format json:reports/cucumber/cucumber.json'],
    ['a tag with no @', `${fixed} --tags smoke`],
    ['a tag expression word', `${fixed} --tags not`],
    ['an empty tag', `${fixed} --tags @`],
    ['a 65-character tag', `${fixed} --tags @${'a'.repeat(65)}`],
    ['a tag starting with a dash', `${fixed} --tags @-a`],
    ['a tag with a leading character', `${fixed} --tags x@smoke`],
    ['a tag with a parenthesis', `${fixed} --tags @a)`],
    ['a tag with a semicolon', `${fixed} --tags @a;`],
    ['a tag joined to its flag', `${fixed} --tags=@a`],
    ['a profile', `${fixed} --profile ci`],
    ['a short profile', `${fixed} -p ci`],
    ['a configuration file', `${fixed} --config x.js`],
    ['an import', `${fixed} --import x.ts`],
    ['a require', `${fixed} --require x.js`],
    ['a dry run', `${fixed} --dry-run`],
    ['a leading environment assignment', `NODE_OPTIONS=--require=x ${fixed}`],
    ['a leading AGENT_FLOW_ROLE assignment, which captureFact takes off before the grammar', `AGENT_FLOW_ROLE=qa ${fixed}`],
    ['another runner', 'cucumber --format json:reports/cucumber/cucumber.json'],
    ['an upper-case runner', 'CUCUMBER-JS --format json:reports/cucumber/cucumber.json'],
    ['npx twice', `npx npx ${fixed}`],
    ['an npx option', `npx -y ${fixed}`],
    ['a leading space', ` ${fixed}`],
    ['a trailing space', `${fixed} `],
    ['two spaces', `cucumber-js  ${format}`],
    ['a chained command', `${fixed}; true`],
    ['a chained command after a space', `${fixed} && true`],
    ['a redirection', `${fixed} > x`],
    ['a parent directory path', `${fixed} features/../x`],
    ['a glob', `${fixed} features/*.feature`],
    ['a path with a line number', `${fixed} features/a.feature:12`],
    ['a quoted format', "cucumber-js --format 'json:reports/cucumber/cucumber.json'"],
  ])('refuses %s', (_label, command) => {
    expect(isCucumberCommand(command)).toBe(false)
  })

  // The plain form is accepted, not widened: every attack the vitest grammar refuses stays refused.
  it.each<[string, string]>([
    ['a redirect planting the report', 'npx cucumber-js > reports/cucumber/cucumber.json'],
    ['a detached write into the report', 'echo {} > reports/cucumber/cucumber.json'],
    ['a chained conjunction', 'npx cucumber-js && echo done'],
    ['a chained disjunction', 'npx cucumber-js || echo done'],
    ['a command before it', 'echo done; npx cucumber-js'],
    ['a pipe', 'npx cucumber-js | tee x'],
    ['a background run', 'npx cucumber-js &'],
    ['an append', 'npx cucumber-js >> x'],
    ['a newline and a second command', 'npx cucumber-js\necho done'],
    ['a configuration file', 'npx cucumber-js --config x.js'],
    ['a short profile', 'npx cucumber-js -p ci'],
    ['a profile', 'npx cucumber-js --profile ci'],
    ['another root', 'npx cucumber-js --root /tmp'],
    ['another dir', 'npx cucumber-js --dir /tmp'],
    ['a second format', `npx cucumber-js ${format} ${format}`],
    [
      'a format split from its value',
      'npx cucumber-js --format json:reports/cucumber/cucumber.json --format json:reports/cucumber/cucumber.json',
    ],
    ['another format', 'npx cucumber-js --format progress'],
    ['another format path', 'npx cucumber-js --format json:/tmp/cucumber.json'],
    ['another formatter', 'npx cucumber-js --format summary'],
    ['a quoted format', "npx cucumber-js --format 'json:reports/cucumber/cucumber.json'"],
    ['a double-quoted path', 'npx cucumber-js "features/phase-3"'],
    ['a shell substitution', 'npx cucumber-js $(echo features)'],
    ['a command substitution', 'npx cucumber-js `echo features`'],
    ['a variable', 'npx cucumber-js $FEATURES'],
    ['an import', 'npx cucumber-js --import x.ts'],
    ['a dry run', 'npx cucumber-js --dry-run'],
    ['a leading AGENT_FLOW_ROLE assignment, which captureFact takes off before the grammar', 'AGENT_FLOW_ROLE=qa npx cucumber-js'],
    ['a leading environment assignment', 'NODE_OPTIONS=--require=x npx cucumber-js'],
  ])('refuses %s on the plain form', (_label, command) => {
    expect(isCucumberCommand(command)).toBe(false)
  })
})
