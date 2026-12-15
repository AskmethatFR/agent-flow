import { describe, expect, it } from 'vitest'
import { isVitestCommand } from './vitest-command'

const reporter = '--reporter=json'
const output = '--outputFile=reports/vitest/vitest.json'
const fixed = `vitest run ${reporter} ${output}`

describe('isVitestCommand', () => {
  it.each([
    ['the fixed form', fixed],
    ['the fixed form through npx', `npx ${fixed}`],
  ])('accepts %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(true)
  })

  // The tool configuration writes the report at the fixed path, so the plain form is the one an
  // agent types (#262, S1). Both flags stay accepted: a command that names them names the same
  // file, and each of `reporter` and `outputFile` is accepted alone or together, at most once each.
  it.each([
    ['the plain form', 'vitest run'],
    ['the plain form through npx', 'npx vitest run'],
    ['a plain filter', 'npx vitest run capture/shared/src/fact-append'],
    ['a plain project', 'npx vitest run --project=core'],
    ['a plain project and a filter', 'npx vitest run --project=core core/src/drift'],
    ['a plain filter the tool matches no file for', 'npx vitest run nosuchthing'],
    ['a plain run with the reporter alone', `npx vitest run ${reporter}`],
    ['a plain run with the output file alone', `npx vitest run ${output}`],
  ])('accepts %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(true)
  })

  it.each([
    ['no command', undefined],
    ['a number', 42],
    ['an empty command', ''],
    ['an echo into the report path', 'echo {} > reports/vitest/vitest.json'],
    ['a leading NODE_OPTIONS assignment', `NODE_OPTIONS=--require=x ${fixed}`],
    ['a leading VITEST_ assignment', `VITEST_MODE=x ${fixed}`],
    ['a leading AGENT_FLOW_ROLE assignment, which captureFact takes off before the grammar', `AGENT_FLOW_ROLE=qa ${fixed}`],
    ['npx twice', `npx npx ${fixed}`],
    ['an npx option', `npx -y ${fixed}`],
    ['another runner', `npx vite run ${reporter} ${output}`],
    ['no run subcommand', `npx vitest ${reporter} ${output}`],
    ['the watch subcommand', `npx vitest watch ${reporter} ${output}`],
    ['a leading space', ` ${fixed}`],
    ['two spaces after npx', `npx  ${fixed}`],
    ['a tab after npx', `npx\t${fixed}`],
    ['an upper-case runner', `npx VITEST run ${reporter} ${output}`],
  ])('refuses %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(false)
  })

  it('accepts the two fixed flags in either order', () => {
    expect(isVitestCommand(`npx vitest run ${output} ${reporter}`)).toBe(true)
  })

  it.each([
    ['the reporter twice', `npx ${fixed} ${reporter}`],
    ['the output file twice', `npx ${fixed} ${output}`],
    ['another output file', `npx vitest run ${reporter} --outputFile=reports/vitest/other.json`],
    ['another output file next to the fixed one', `npx ${fixed} --outputFile=/tmp/vitest.json`],
    ['an output file split from its flag', `npx vitest run ${reporter} --outputFile reports/vitest/vitest.json`],
    ['another reporter', `npx vitest run --reporter=verbose ${output}`],
    ['a second reporter', `npx ${fixed} --reporter=verbose`],
    ['the reporters flag', `npx ${fixed} --reporters=json`],
    ['a configuration file', `npx ${fixed} --config x`],
    ['a short configuration file', `npx ${fixed} -c x`],
    ['the configFile flag', `npx ${fixed} --configFile=x`],
    ['another root', `npx ${fixed} --root=/tmp`],
    ['another dir', `npx ${fixed} --dir=/tmp`],
    ['a json format into another path', `npx ${fixed} --format=json:/tmp/x.json`],
    ['the watch flag', `npx ${fixed} --watch`],
    ['a trailing space', `npx ${fixed} `],
    ['two spaces between the flags', `npx vitest run ${reporter}  ${output}`],
    ['a chained command', `npx ${fixed}; true`],
    ['a chained command after a space', `npx ${fixed} && true`],
    ['a pipe', `npx ${fixed} | tee x`],
    ['a background run', `npx ${fixed} &`],
    ['a redirection', `npx ${fixed} > x`],
    ['a newline then another command', `npx ${fixed}\ntrue`],
    ['a quoted reporter', `npx vitest run '--reporter=json' ${output}`],
    ['a double-quoted output file', `npx vitest run ${reporter} "${output}"`],
    ['an escaped reporter', `npx vitest run \\${reporter} ${output}`],
    ['a command substitution', `npx ${fixed} $(true)`],
    ['a backquoted substitution', `npx ${fixed} \`true\``],
  ])('refuses %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(false)
  })

  // #262 S2 (AC3): every refusal above holds for the plain form too, the one the tool configuration
  // captures. A command that plants, redirects, splits or renames the report from the command line
  // is no capture, whether or not it names the report.
  const plain = 'npx vitest run'

  it.each([
    ['a redirect that plants the report', 'echo {} > reports/vitest/vitest.json'],
    ['a run redirected into the report', `${plain} > reports/vitest/vitest.json`],
    ['a run redirected with no space', `${plain}>reports/vitest/vitest.json`],
    ['a run chained after another command', `echo done; ${plain}`],
    ['a run chained with another command', `${plain}; echo done`],
    ['a run chained with a conjunction', `${plain} && echo done`],
    ['a run chained with a disjunction', `${plain} || echo done`],
    ['a run piped into another command', `${plain} | tee x`],
    ['a run backgrounded', `${plain} &`],
    ['a run followed by a newline and another command', `${plain}\necho done`],
    ['a run with a configuration file', `${plain} --config vitest.config.ts`],
    ['a run with a joined configuration file', `${plain} --config=vitest.config.ts`],
    ['a run with a short configuration file', `${plain} -c vitest.config.ts`],
    ['a run with the configFile flag', `${plain} --configFile=vitest.config.ts`],
    ['a run with another root', `${plain} --root=/tmp`],
    ['a run with another dir', `${plain} --dir=/tmp`],
    ['a run with another output file', `${plain} --outputFile=/tmp/vitest.json`],
    ['a run with the output file twice', `${plain} --outputFile=reports/vitest/vitest.json --outputFile=reports/vitest/other.json`],
    ['a run with an output file split from its flag', `${plain} --outputFile reports/vitest/vitest.json`],
    ['a run with another format', `${plain} --format=json`],
    ['a run with a json format into a path', `${plain} --format=json:/tmp/x.json`],
    ['a run with another reporter', `${plain} --reporter=verbose`],
    ['a run with the reporters flag', `${plain} --reporters=json`],
    ['a run with a quoted reporter', `${plain} '--reporter=json'`],
    ['a run with a variable in the output file', `${plain} --outputFile=$HOME/vitest.json`],
    ['a run with a glob in the output file', `${plain} --outputFile=reports/vitest/*.json`],
  ])('refuses a plain run with %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(false)
  })

  it.each([
    ['a one-character project', `${fixed} --project=a`],
    ['a 64-character project', `${fixed} --project=${'a'.repeat(64)}`],
    ['a project of every allowed character', `${fixed} --project=AZaz09_-`],
    ['two projects', `${fixed} --project=core --project=capture-shared`],
    ['the same project twice', `${fixed} --project=core --project=core`],
    ['a project before the fixed flags', `vitest run --project=core ${reporter} ${output}`],
    ['a project between the fixed flags', `vitest run ${reporter} --project=core ${output}`],
  ])('accepts %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(true)
  })

  it.each([
    ['an empty project', `${fixed} --project=`],
    ['a 65-character project', `${fixed} --project=${'a'.repeat(65)}`],
    ['a project with a dot', `${fixed} --project=a.b`],
    ['a project with a slash', `${fixed} --project=a/b`],
    ['a project with a glob', `${fixed} --project=a*`],
    ['a project with a trailing semicolon', `${fixed} --project=a;`],
    ['a project with a leading character', `${fixed} x--project=a`],
    ['a project split from its flag', `${fixed} --project core`],
    ['a project with a single dash', `${fixed} -project=core`],
    ['an upper-case project flag', `${fixed} --PROJECT=core`],
  ])('refuses %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(false)
  })

  // A project name never starts with a dash, so it is never read as a flag (Security F3 on #128).
  it.each([
    ['the core project', `${fixed} --project=core`, true],
    ['the capture-shared project', `${fixed} --project=capture-shared`, true],
    ['a project named like the config flag', `${fixed} --project=--config`, false],
    ['a project starting with a dash', `${fixed} --project=-x`, false],
  ])('judges %s by its first character', (_label, command, accepted) => {
    expect(isVitestCommand(command)).toBe(accepted)
  })

  it.each([
    ['a one-character path filter', `${fixed} a`],
    ['a path filter starting with a digit', `${fixed} 0`],
    ['a path filter starting with an underscore', `${fixed} _a`],
    ['a 256-character path filter', `${fixed} a${'b'.repeat(255)}`],
    ['a path filter of every allowed character', `${fixed} aAZaz09_./-`],
    ['a path to a test file', `${fixed} capture/claude-code/src/fact-capture/vitest-command.test.ts`],
    ['a path filter ending with a slash', `${fixed} core/`],
    ['two path filters and a project', `${fixed} core --project=core tests/a.test.ts`],
    ['a path filter before the fixed flags', `npx vitest run core ${reporter} ${output}`],
    ['a path filter named like the runner', `${fixed} vitest`],
  ])('accepts %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(true)
  })

  it.each([
    ['a 257-character path filter', `${fixed} a${'b'.repeat(256)}`],
    ['a path filter starting with a dot', `${fixed} .a`],
    ['a path filter starting with a slash', `${fixed} /etc`],
    ['a path filter starting with a dash', `${fixed} -a`],
    ['a parent directory alone', `${fixed} ..`],
    ['a parent directory inside a path', `${fixed} a/../b`],
    ['a parent directory at the end of a path', `${fixed} a/..`],
    ['two dots inside a name', `${fixed} a..b`],
    ['a glob', `${fixed} tests/*.test.ts`],
    ['a path filter with a trailing semicolon', `${fixed} a;`],
    ['a path filter with an equals sign', `${fixed} a=b`],
    ['a home path', `${fixed} ~/x`],
    ['a path filter with a variable', `${fixed} a$HOME`],
  ])('refuses %s', (_label, command) => {
    expect(isVitestCommand(command)).toBe(false)
  })
})
