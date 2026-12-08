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

  it.each<[string, unknown]>([
    ['no command', undefined],
    ['a number', 42],
    ['an empty command', ''],
    ['no flag', 'npx cucumber-js'],
    ['no format', 'npx cucumber-js features'],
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
})
