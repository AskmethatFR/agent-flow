import { createHash, randomUUID } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { captureFact as captureFactUnder } from './fact-capture'

// The host state goes under the injected home, inside the test's root, never under the real home.
const captureFact = (input: string, projectDir: string | undefined, clock: () => Date) =>
  captureFactUnder(input, projectDir, clock, home)

const literal = 'npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json'
// Each test's run ends five seconds after its own fixture is written and lasts a minute: the report
// written in beforeEach falls inside it, mtime and ctime both, whatever the suite's duration.
let end: Date
const now = () => end

const qaStep = {
  id: '7',
  title: 'qa: review',
  role: 'qa',
  status: 'in_progress',
  origin: 'planned',
  startedAt: '2026-11-23T11:00:00.000Z',
  endedAt: null,
}

const passing = (overlays: Record<string, unknown> = {}, response: Record<string, unknown> = {}) =>
  JSON.stringify({
    hook_event_name: 'PostToolUse',
    cwd: worktree,
    agent_type: 'qa',
    tool_name: 'Bash',
    tool_input: { command: literal, description: 'Run vitest' },
    tool_response: { stdout: 'JSON report written', stderr: '', interrupted: false, isImage: false, ...response },
    tool_use_id: 'toolu_01',
    duration_ms: 60_000,
    ...overlays,
  })

// The PreToolUse of a run: the host starts it before it ends it.
const starting = (run: string, overlays: Record<string, unknown> = {}) =>
  JSON.stringify({
    hook_event_name: 'PreToolUse',
    cwd: worktree,
    agent_type: 'qa',
    tool_name: 'Bash',
    tool_input: { command: literal, description: 'Run vitest' },
    tool_use_id: run,
    ...overlays,
  })

// The paths are named at load, nothing is created then: the event tables below are built at
// collection, before any test runs, and each event carries the worktree as its cwd. Each test makes
// the tree, its root created exclusively (a directory already there fails the test), and removes it.
const root = join(realpathSync(tmpdir()), `fact-capture-${randomUUID()}`)
const worktree = join(root, 'worktree')
const factsPath = join(worktree, '.agent-flow', 'verified-facts.jsonl')
const home = join(root, 'home')

beforeEach(() => {
  mkdirSync(root, { mode: 0o700 })
  mkdirSync(home)
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  mkdirSync(join(worktree, 'reports', 'vitest'), { recursive: true })
  writeFileSync(join(worktree, '.agent-flow', 'plan.json'), JSON.stringify({ issue: '#128', title: 'Facts', steps: [qaStep] }))
  writeFileSync(
    join(worktree, 'reports', 'vitest', 'vitest.json'),
    JSON.stringify({ numTotalTests: 9, numPassedTests: 8, numFailedTestSuites: 1 }),
  )
  end = new Date(Date.now() + 5000)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('captureFact', () => {
  // Every run below was started: a run with no start leaves no line (docs verified-facts.md S17).
  beforeEach(() => {
    captureFact(starting('toolu_01'), worktree, () => new Date(end.getTime() - 60_000))
  })

  it('appends one fact, at the run end, for a passing run of the literal vitest command', () => {
    expect(captureFact(passing(), worktree, now)).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at: end.toISOString(), tool: 'vitest', step: '7', attachment: 'role', role: 'qa', roleFrom: 'host', passed: 8, total: 9, failedSuites: 1 })}\n`,
    )
  })

  it('appends one fact for the literal command without npx', () => {
    const command = 'vitest run --reporter=json --outputFile=reports/vitest/vitest.json'
    expect(captureFact(passing({ tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '7', passed: 8, total: 9 })
  })

  it.each([
    ['a project and a path filter', `${literal} --project=core capture/claude-code/src`],
    ['the fixed flags after the filters', 'vitest run --project=core --outputFile=reports/vitest/vitest.json tests --reporter=json'],
  ])('appends one fact for a command of the vitest grammar with %s', (_label, command) => {
    expect(captureFact(passing({ tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '7', passed: 8, total: 9 })
  })

  // #131: a cucumber-js or Stryker command of its grammar leaves the fact of its own report.
  it.each<[string, string, string, string, Record<string, unknown>]>([
    [
      'cucumber-js',
      'npx cucumber-js features --format json:reports/cucumber/cucumber.json',
      'reports/cucumber/cucumber.json',
      JSON.stringify([{ elements: [{ steps: [{ result: { status: 'passed' } }] }, { steps: [{ result: { status: 'failed' } }] }] }]),
      { passed: 1, total: 2, failedSuites: 0 },
    ],
    [
      'stryker',
      'npx stryker run --mutate core/src/a.ts',
      'reports/mutation/mutation.json',
      JSON.stringify({ schemaVersion: '1.0', files: { 'a.ts': { mutants: [{ status: 'Killed' }, { status: 'NoCoverage' }] } } }),
      { detected: 1, surviving: 1 },
    ],
  ])('appends one %s fact for a run of its grammar', (tool, command, path, report, counts) => {
    mkdirSync(join(worktree, path, '..'), { recursive: true })
    writeFileSync(join(worktree, path), report)
    expect(captureFact(passing({ tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at: end.toISOString(), tool, step: '7', attachment: 'role', role: 'qa', roleFrom: 'host', ...counts })}\n`,
    )
  })

  it.each([
    ['a whole-repo Stryker run', 'npx stryker run'],
    ['the mutation npm script', 'npm run mutation -- --mutate core/src/a.ts'],
    ['a cucumber-js run with a profile', 'npx cucumber-js --profile ci features'],
  ])('writes nothing for %s', (_label, command) => {
    expect(captureFact(passing({ tool_input: { command } }), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  it('records a leading AGENT_FLOW_ROLE as an agent-supplied role when the event carries no agent type', () => {
    const command = `AGENT_FLOW_ROLE=dev-a ${literal}`
    expect(captureFact(passing({ agent_type: undefined, tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '7', attachment: 'only-step', role: 'dev-a', roleFrom: 'agent' })
  })

  it('ignores a leading AGENT_FLOW_ROLE when the host gave a role', () => {
    const command = `AGENT_FLOW_ROLE=dev-a ${literal}`
    expect(captureFact(passing({ tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ role: 'qa', roleFrom: 'host' })
  })

  it('leaves a fact with no role for a leading AGENT_FLOW_ROLE that is no role id', () => {
    const command = `AGENT_FLOW_ROLE=reviewer ${literal}`
    expect(captureFact(passing({ agent_type: undefined, tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ role: null, roleFrom: null })
  })

  // The id is the agent's text and the command ran in a shell: an id that carries shell syntax is no
  // prefix, so the command is refused whole and no fact is left.
  it.each([
    ['a semicolon', 'x;echo>reports/vitest/vitest.json'],
    ['an ampersand', 'x&echo>reports/vitest/vitest.json'],
    ['a pipe', 'x|tee'],
    ['a redirect', 'x>reports/vitest/vitest.json'],
    ['a command substitution', '$(x)'],
    ['a backquote', '`x`'],
    ['a newline', 'x\necho'],
    ['a tab', 'x\techo'],
  ])('writes nothing for a leading AGENT_FLOW_ROLE whose id carries %s', (_label, id) => {
    const command = `AGENT_FLOW_ROLE=${id} ${literal}`
    expect(captureFact(passing({ agent_type: undefined, tool_input: { command } }), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  // The role prefix is looked for in the command's text, so a command that is no string must still be
  // refused whole, even when its text would read as a prefixed vitest command.
  it.each<[string, unknown]>([
    ['an array that reads as a prefixed command', [`AGENT_FLOW_ROLE=dev-a ${literal}`]],
    ['an array that reads as the bare command', [literal]],
    ['an array of an array that reads as a prefixed command', [[`AGENT_FLOW_ROLE=dev-a ${literal}`]]],
    ['an object', { command: `AGENT_FLOW_ROLE=dev-a ${literal}` }],
    ['a number', 42],
    ['null', null],
    ['a boolean', true],
  ])('writes nothing for a command that is %s', (_label, command) => {
    expect(captureFact(passing({ agent_type: undefined, tool_input: { command } }), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['an echo into the report path', 'echo {} > reports/vitest/vitest.json'],
    ['a role assignment after the command', `${literal} AGENT_FLOW_ROLE=dev-a`],
    ['a role assignment after another command', `true; AGENT_FLOW_ROLE=dev-a ${literal}`],
    // Cut at the length of the prefix from a start that is not the command's own, this would leave the vitest command.
    ['a role assignment mid-command that ends in npx', 'xxxxAGENT_FLOW_ROLE=npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json'],
    ['two role assignments', `AGENT_FLOW_ROLE=dev-a AGENT_FLOW_ROLE=qa ${literal}`],
    ['a role assignment and another assignment', `AGENT_FLOW_ROLE=dev-a NODE_OPTIONS=--require=x ${literal}`],
    ['a role assignment with no id', `AGENT_FLOW_ROLE= ${literal}`],
    ['a role assignment and two spaces', `AGENT_FLOW_ROLE=dev-a  ${literal}`],
    ['a role assignment and no command', 'AGENT_FLOW_ROLE=dev-a'],
    ['a configuration file', `${literal} --config x`],
    ['a chained command', `${literal}; true`],
    ['an extra argument', `${literal} --watch`],
    ['a trailing space', `${literal} `],
    ['a leading environment assignment', `NODE_OPTIONS=--require=x ${literal}`],
    ['another output file', 'npx vitest run --reporter=json --outputFile=reports/vitest/other.json'],
    ['no command', undefined],
  ])('writes nothing for %s', (_label, command) => {
    expect(captureFact(passing({ tool_input: { command } }), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['an interrupted run', passing({}, { interrupted: true })],
    ['a run whose interrupted flag is missing', passing({ tool_response: { stdout: '' } })],
    ['a run moved to the background, not ended', passing({}, { backgroundTaskId: 'b1', timedOutAfterMs: 3000 })],
    ['a run moved to the background, whatever its interrupted flag', passing({ tool_response: { backgroundTaskId: 'b1' } })],
    ['a PreToolUse event with no tool_use_id', passing({ hook_event_name: 'PreToolUse', tool_use_id: undefined })],
    ['an event with no name', passing({ hook_event_name: undefined })],
    ['another tool', passing({ tool_name: 'Agent' })],
    ['no tool name', passing({ tool_name: undefined })],
  ])('writes nothing for %s', (_label, input) => {
    expect(captureFact(input, worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  const failing = (overlays: Record<string, unknown> = {}) =>
    passing({
      hook_event_name: 'PostToolUseFailure',
      tool_response: undefined,
      error: 'Exit code 1\nJSON report written',
      is_interrupt: false,
      ...overlays,
    })

  it('appends one fact for a failing run, which the host delivers as PostToolUseFailure', () => {
    expect(captureFact(failing(), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '7', role: 'qa', passed: 8, failedSuites: 1 })
  })

  it.each([
    ['an interrupted failing run', failing({ is_interrupt: true })],
    ['a failing run whose interrupt flag is missing', failing({ is_interrupt: undefined })],
    ['a failing run of another tool', failing({ tool_name: 'Agent' })],
  ])('writes nothing for %s', (_label, input) => {
    expect(captureFact(input, worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['no project directory', undefined],
    ['an empty project directory', ''],
  ])('writes nothing with %s', (_label, projectDir) => {
    expect(captureFact(passing(), projectDir, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  // Scope (docs verified-facts.md): the hook leaves the worktree alone unless the realpath of the
  // event's cwd is the worktree root, so a subagent run in a subdirectory or elsewhere leaves no line.
  it.each<[string, () => unknown]>([
    ['no cwd', () => undefined],
    ['an empty cwd', () => ''],
    ['a non-string cwd', () => 42],
    ['a cwd that does not resolve', () => join(root, 'missing')],
    ['a subdirectory of the worktree', () => join(worktree, 'reports')],
    ['the parent of the worktree', () => root],
    ['another directory', () => tmpdir()],
    ['a relative path to the worktree', () => relative(process.cwd(), worktree)],
  ])('writes nothing for %s', (_label, cwdOf) => {
    expect(captureFact(passing({ cwd: cwdOf() }), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  it('writes nothing with an empty project directory, even for a cwd that the empty path resolves to', () => {
    expect(captureFact(passing({ cwd: process.cwd() }), '', now)).toBeUndefined()
  })

  // The end of the run is marked first, so the registry refuses it before the writer is reached.
  it('refuses a project directory that does not resolve, and writes no line', () => {
    expect(captureFact(passing(), join(root, 'missing'), now)).toEqual({
      accepted: false,
      errors: [{ file: 'runs.jsonl', location: null, field: null, message: 'worktree cannot be resolved' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  // A run ends once: before a second end in one test, the registry is cleared and the run started again.
  const startAgain = () => {
    rmSync(join(home, '.local'), { recursive: true })
    captureFact(starting('toolu_01'), worktree, () => new Date(end.getTime() - 60_000))
  }

  it('appends one fact when the cwd or the project directory is a link that resolves to the worktree root', () => {
    const link = join(root, 'link')
    symlinkSync(worktree, link)
    expect(captureFact(passing({ cwd: link }), worktree, now)).toEqual({ accepted: true })
    startAgain()
    expect(captureFact(passing({ cwd: worktree }), link, now)).toEqual({ accepted: true })
  })

  it.each(['garbage', '', 'null', '[]', '42', '"text"', passing({ tool_input: 'text' })])('writes nothing for the input %j', (input) => {
    expect(captureFact(input, worktree, now)).toBeUndefined()
  })

  const paddedTo = (length: number): string => {
    const event = passing({ padding: '' })
    return event.replace('"padding":""', `"padding":"${'x'.repeat(length - event.length)}"`)
  }

  const stale = {
    accepted: false,
    errors: [{ file: 'reports/vitest/vitest.json', location: null, field: null, message: 'was not written during the run' }],
  }

  it('takes duration_ms as the length of the run that ends at the clock: the report must fall inside it', () => {
    const { mtimeMs, ctimeMs } = statSync(join(worktree, 'reports', 'vitest', 'vitest.json'))
    const endAt = (duration: number) => () => new Date(Math.floor(Math.min(mtimeMs, ctimeMs)) + duration)
    expect(captureFact(passing({ duration_ms: 4999 }), worktree, endAt(5000))).toEqual(stale)
    expect(existsSync(factsPath)).toBe(false)
    startAgain()
    expect(captureFact(passing({ duration_ms: 5000 }), worktree, endAt(5000))).toEqual({ accepted: true })
  })

  it('writes nothing for a report older than the run, whatever the event says of the report', () => {
    expect(captureFact(passing({ duration_ms: 1 }), worktree, now)).toEqual(stale)
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['no duration_ms', undefined],
    ['a string', '631'],
    ['a fraction', 631.5],
    ['a negative integer', -1],
    ['null (what JSON makes of NaN and Infinity)', null],
    ['an integer past the safe range', Number.MAX_SAFE_INTEGER + 1],
    ['an object', {}],
  ])('writes nothing for a duration_ms that is %s', (_label, duration) => {
    expect(captureFact(passing({ duration_ms: duration }), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['zero', 0, stale],
    ['the largest safe integer', Number.MAX_SAFE_INTEGER, { accepted: true }],
  ])('reads %s as a duration_ms', (_label, duration, expected) => {
    expect(captureFact(passing({ duration_ms: duration }), worktree, now)).toEqual(expected)
  })

  it('reads an input of exactly MAX_TEXT_LENGTH characters', () => {
    expect(captureFact(paddedTo(MAX_TEXT_LENGTH), worktree, now)).toEqual({ accepted: true })
  })

  it('writes nothing for an input one character past MAX_TEXT_LENGTH', () => {
    expect(captureFact(paddedTo(MAX_TEXT_LENGTH + 1), worktree, now)).toBeUndefined()
    expect(existsSync(factsPath)).toBe(false)
  })
})

// Overlap (docs verified-facts.md S17): each vitest run of the worktree is marked in runs.jsonl, in
// the host state folder of the worktree realpath, at its PreToolUse (start) and its end.
describe('captureFact with the run registry', () => {
  const registryOf = (tree: string) =>
    join(home, '.local/state/agent-flow/worktrees', createHash('sha256').update(tree).digest('hex'), 'runs.jsonl')
  const registry = () => registryOf(worktree)
  const at = (offset: number) => () => new Date(end.getTime() + offset)
  const ending = (run: string, overlays: Record<string, unknown> = {}, response: Record<string, unknown> = {}) =>
    passing({ tool_use_id: run, ...overlays }, response)
  const startLine = (run: string, clock: () => Date, tool = 'vitest') => JSON.stringify({ run, tool, start: clock().toISOString() })
  const endLine = (run: string, clock: () => Date) => JSON.stringify({ run, end: clock().toISOString() })

  it('marks the start of a vitest run on its PreToolUse, and writes no fact', () => {
    expect(captureFact(starting('toolu_01'), worktree, at(-60_000))).toEqual({ accepted: true })
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', at(-60_000))}\n`)
    expect(existsSync(factsPath)).toBe(false)
  })

  it('marks the start of any Bash command that mentions vitest, in the grammar or not', () => {
    const command = 'vitest --watch'
    expect(captureFact(starting('toolu_01', { tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', now)}\n`)
  })

  // #131: a cucumber-js or Stryker run is a run of the registry too, in its grammar or not.
  it.each([
    ['cucumber-js', 'npx cucumber-js --profile ci'],
    ['stryker', 'npx stryker run'],
  ])('marks the start and the end of any Bash command that mentions %s', (tool, command) => {
    captureFact(starting('toolu_01', { tool_input: { command } }), worktree, at(-60_000))
    captureFact(ending('toolu_01', { tool_input: { command } }), worktree, now)
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', at(-60_000), tool)}\n${endLine('toolu_01', now)}\n`)
  })

  // QA-F3 on #131: a start names its tool, one start per tool the command mentions.
  it('marks one start per tool a command mentions, in the registry order', () => {
    const command = 'npx stryker run --mutate a.ts && npx vitest run && npx cucumber-js'
    expect(captureFact(starting('toolu_01', { tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(readFileSync(registry(), 'utf8')).toBe(
      ['vitest', 'cucumber-js', 'stryker'].map((tool) => `${startLine('toolu_01', now, tool)}\n`).join(''),
    )
  })

  const strykerCommand = 'npx stryker run --mutate core/src/a.ts'
  const cucumberCommand = 'npx cucumber-js --format json:reports/cucumber/cucumber.json'
  const cucumberReport = JSON.stringify([{ elements: [{ steps: [{ result: { status: 'passed' } }] }] }])

  it('appends the vitest fact while a Stryker run of the worktree is in flight', () => {
    captureFact(starting('toolu_02', { tool_input: { command: strykerCommand } }), worktree, at(-50_000))
    captureFact(starting('toolu_01'), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ tool: 'vitest', passed: 8, total: 9 })
  })

  it('appends the cucumber-js fact while a Stryker run of the worktree is in flight', () => {
    mkdirSync(join(worktree, 'reports', 'cucumber'))
    writeFileSync(join(worktree, 'reports', 'cucumber', 'cucumber.json'), cucumberReport)
    captureFact(starting('toolu_02', { tool_input: { command: strykerCommand } }), worktree, at(-50_000))
    captureFact(starting('toolu_01', { tool_input: { command: cucumberCommand } }), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01', { tool_input: { command: cucumberCommand } }), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ tool: 'cucumber-js', passed: 1, total: 1 })
  })

  it.each([
    ['cucumber-js', cucumberCommand, cucumberCommand],
    ['vitest', literal, 'npx stryker run && vitest --watch'],
  ])('writes no %s line while another run of that tool is in flight', (tool, command, other) => {
    mkdirSync(join(worktree, 'reports', 'cucumber'))
    writeFileSync(join(worktree, 'reports', 'cucumber', 'cucumber.json'), cucumberReport)
    captureFact(starting('toolu_02', { tool_input: { command: other } }), worktree, at(-50_000))
    captureFact(starting('toolu_01', { tool_input: { command } }), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01', { tool_input: { command } }), worktree, now)).toEqual({
      accepted: false,
      errors: [{ file: 'runs.jsonl', location: null, field: null, message: `overlaps another ${tool} run` }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  // SEC-F1 on #131: an npm script writes the same fixed report path without naming the tool, so the
  // start is marked on `cucumber` for cucumber-js and on `stryker` or `mutat` for Stryker.
  const mutationScript = 'npm run mutation -- --mutate core/src/a.ts'
  const bddScript = 'npm run bdd -- --format json:reports/cucumber/cucumber.json'

  it.each([
    ['vitest', 'npm test'],
    ['stryker', mutationScript],
    ['stryker', 'npm run mutation'],
    ['stryker', 'npx stryker run'],
    ['cucumber-js', bddScript],
    ['cucumber-js', 'npx cucumber-js'],
  ])('marks a %s start for the command %s', (tool, command) => {
    expect(captureFact(starting('toolu_01', { tool_input: { command } }), worktree, now)).toEqual({ accepted: true })
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', now, tool)}\n`)
  })

  // #262 S5: the root npm test script is a vitest run form: it marks start and end in the registry
  // but leaves no fact, the command grammar still refusing it (toolOf undefined).
  it('marks the end of an npm test run and writes no fact, whatever the fresh report at the fixed path', () => {
    captureFact(starting('toolu_01', { tool_input: { command: 'npm test' } }), worktree, at(-60_000))
    expect(captureFact(ending('toolu_01', { tool_input: { command: 'npm test' } }), worktree, now)).toBeUndefined()
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', at(-60_000))}\n${endLine('toolu_01', now)}\n`)
    expect(existsSync(factsPath)).toBe(false)
  })

  // SEC-F1 on #262: the end mark is recorded for every registered run before the grammar check
  // (fact-capture.ts:119-125), so a refused command never leaves a start without its end: a vitest
  // command outside the grammar, and the npm test run with the fixed report path that F1 names,
  // both mark their start and their end and leave no fact.
  it.each([
    ['a refused vitest command', 'npx vitest --watch'],
    ['a refused npm test run with the fixed report path', 'npm test --reporter=json --outputFile=reports/vitest/vitest.json'],
  ])('marks the start and the end of %s and writes no fact', (_label, command) => {
    captureFact(starting('toolu_01', { tool_input: { command } }), worktree, at(-60_000))
    expect(captureFact(ending('toolu_01', { tool_input: { command } }), worktree, now)).toBeUndefined()
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', at(-60_000))}\n${endLine('toolu_01', now)}\n`)
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['vitest', literal, 'npm test'],
    ['stryker', strykerCommand, mutationScript],
    ['cucumber-js', cucumberCommand, bddScript],
  ])('writes no %s line while the npm script of that tool is in flight', (tool, command, other) => {
    mkdirSync(join(worktree, 'reports', 'cucumber'))
    writeFileSync(join(worktree, 'reports', 'cucumber', 'cucumber.json'), cucumberReport)
    captureFact(starting('toolu_02', { tool_input: { command: other } }), worktree, at(-50_000))
    captureFact(starting('toolu_01', { tool_input: { command } }), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01', { tool_input: { command } }), worktree, now)).toEqual({
      accepted: false,
      errors: [{ file: 'runs.jsonl', location: null, field: null, message: `overlaps another ${tool} run` }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each<[string, string]>([
    ['a command that does not mention vitest', starting('toolu_01', { tool_input: { command: 'npm run lint' } })],
    ['no command', starting('toolu_01', { tool_input: {} })],
    ['another tool', starting('toolu_01', { tool_name: 'Agent' })],
    ['no tool_use_id', starting('toolu_01', { tool_use_id: undefined })],
    ['a tool_use_id that is not a string', starting('toolu_01', { tool_use_id: 1 })],
    // USER-R3 on #131: only the run forms register, not a command that merely names a tool's files.
    ['a grep for cucumber', starting('toolu_01', { tool_input: { command: 'grep -rn cucumber features' } })],
    ['a listing of the cucumber report folder', starting('toolu_01', { tool_input: { command: 'ls reports/cucumber' } })],
    ['a read of the mutation report reader', starting('toolu_01', { tool_input: { command: 'cat core/src/snapshot/mutation-report.ts' } })],
    ['a listing of the mutation report folder', starting('toolu_01', { tool_input: { command: 'ls reports/mutation' } })],
    ['a grep for mutation', starting('toolu_01', { tool_input: { command: 'grep -rn mutation docs' } })],
    ['another npm script', starting('toolu_01', { tool_input: { command: 'npm run typecheck' } })],
    // SEC-F1 on #262: `npm test` is the bare script only — a command that merely holds its text is
    // another command, and marks nothing.
    ['an echo of npm test', starting('toolu_01', { tool_input: { command: 'echo npm test' } })],
    ['a grep for npm test', starting('toolu_01', { tool_input: { command: 'grep -rn "npm test" docs' } })],
    ['npm test with a reporter flag', starting('toolu_01', { tool_input: { command: 'npm test --reporter=json' } })],
    ['npm test with arguments', starting('toolu_01', { tool_input: { command: 'npm test -- --watch' } })],
  ])('marks nothing and creates nothing under the home for %s', (_label, input) => {
    expect(captureFact(input, worktree, now)).toBeUndefined()
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  it.each<[string, string]>([
    ['the end of a command that mentions no tool', ending('toolu_01', { tool_input: { command: 'npm run lint' } })],
    ['an end with no tool_use_id', ending('toolu_01', { tool_use_id: undefined })],
    // SEC-F1 on #262: only the bare `npm test` is the vitest run form.
    ['an echo of npm test', ending('toolu_01', { tool_input: { command: 'echo npm test' } })],
    ['npm test with arguments', ending('toolu_01', { tool_input: { command: 'npm test -- --watch' } })],
  ])('marks no end and creates nothing under the home for %s', (_label, input) => {
    captureFact(input, worktree, now)
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  it('marks nothing and creates nothing under the home in a worktree with no .agent-flow', () => {
    rmSync(join(worktree, '.agent-flow'), { recursive: true })
    expect(captureFact(starting('toolu_01'), worktree, now)).toMatchObject({ accepted: false })
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  it.each<[string, string]>([
    ['a passing run', ending('toolu_01')],
    ['a failing run', ending('toolu_01', { hook_event_name: 'PostToolUseFailure', tool_response: undefined, is_interrupt: false })],
    ['an interrupted run', ending('toolu_01', {}, { interrupted: true })],
    ['an interrupted failing run', ending('toolu_01', { hook_event_name: 'PostToolUseFailure', tool_response: undefined, is_interrupt: true })],
    ['a run of a command outside the vitest grammar', ending('toolu_01', { tool_input: { command: 'vitest --watch' } })],
    [
      'a failing npm test run',
      ending('toolu_01', { tool_input: { command: 'npm test' }, hook_event_name: 'PostToolUseFailure', tool_response: undefined, is_interrupt: false }),
    ],
  ])('marks the end of %s', (_label, input) => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    captureFact(input, worktree, now)
    expect(readFileSync(registry(), 'utf8')).toBe(`${startLine('toolu_01', at(-60_000))}\n${endLine('toolu_01', now)}\n`)
  })

  it.each<[string, string]>([
    ['a run moved to the background', ending('toolu_01', {}, { backgroundTaskId: 'b1' })],
    ['a PreToolUse', starting('toolu_01')],
    ['an event with no name', ending('toolu_01', { hook_event_name: undefined })],
  ])('marks no end for %s', (_label, input) => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    captureFact(input, worktree, now)
    expect(readFileSync(registry(), 'utf8')).not.toContain('"end"')
  })

  // A run is the one its PreToolUse started: an end with no string tool_use_id, or with one that
  // was never started, is not observed, whether or not another run is in flight.
  const noStart = {
    accepted: false,
    errors: [{ file: 'runs.jsonl', location: null, field: null, message: 'has no start for this run' }],
  }
  const unobserved: [string, Record<string, unknown>, unknown][] = [
    ['no tool_use_id', { tool_use_id: undefined }, undefined],
    ['a tool_use_id that is not a string', { tool_use_id: 1 }, undefined],
    ['a tool_use_id that was never started', { tool_use_id: 'toolu_09' }, noStart],
  ]
  const posts: [string, Record<string, unknown>][] = [
    ['PostToolUse', {}],
    ['PostToolUseFailure', { hook_event_name: 'PostToolUseFailure', tool_response: undefined, is_interrupt: false }],
  ]
  it.each(
    unobserved.flatMap(([id, ofId, refusal]) =>
      posts.flatMap(([post, ofPost]) =>
        [false, true].map((inFlight): [string, Record<string, unknown>, Record<string, unknown>, unknown, boolean] => [
          `${post} with ${id}${inFlight ? ', another run in flight' : ''}`,
          ofId,
          ofPost,
          refusal,
          inFlight,
        ]),
      ),
    ),
  )('writes no line for a %s', (_label, ofId, ofPost, refusal, inFlight) => {
    if (inFlight) captureFact(starting('toolu_02'), worktree, at(-50_000))
    expect(captureFact(ending('toolu_01', { ...ofPost, ...ofId }), worktree, now)).toEqual(refusal)
    expect(existsSync(factsPath)).toBe(false)
  })

  it('appends the fact of a run that no other run overlaps', () => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '7', passed: 8, total: 9 })
  })

  it('writes no second line for a second end of a run that already ended', () => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({ accepted: true })
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({
      accepted: false,
      errors: [{ file: 'runs.jsonl', location: null, field: null, message: 'has already ended' }],
    })
    expect(readFileSync(factsPath, 'utf8').split('\n').filter((line) => line !== '')).toHaveLength(1)
  })

  it('writes no line while another run of the worktree has a start and no end', () => {
    captureFact(starting('toolu_02'), worktree, at(-50_000))
    captureFact(starting('toolu_01'), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({
      accepted: false,
      errors: [{ file: 'runs.jsonl', location: null, field: null, message: 'overlaps another vitest run' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  it('appends the fact when the other run ended before this run started', () => {
    captureFact(starting('toolu_02'), worktree, at(-50_000))
    captureFact(ending('toolu_02'), worktree, at(-45_000))
    captureFact(starting('toolu_01'), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '7', passed: 8, total: 9 })
  })

  it('appends the fact when the other run in flight is in another worktree', () => {
    const other = join(root, 'other')
    mkdirSync(join(other, '.agent-flow'), { recursive: true })
    captureFact(starting('toolu_02', { cwd: other }), other, at(-50_000))
    captureFact(starting('toolu_01'), worktree, at(-40_000))
    expect(captureFact(ending('toolu_01'), worktree, now)).toEqual({ accepted: true })
    expect(readFileSync(registryOf(other), 'utf8')).toBe(`${startLine('toolu_02', at(-50_000))}\n`)
  })

  it('writes no line when the registry holds a line that is not a run mark', () => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    appendFileSync(registry(), 'garbage\n')
    expect(captureFact(ending('toolu_01'), worktree, now)).toMatchObject({ accepted: false })
    expect(existsSync(factsPath)).toBe(false)
  })

  it('writes no line and leaves the target alone when the registry is a link', () => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    const outside = join(root, 'outside.jsonl')
    writeFileSync(outside, `${startLine('toolu_01', at(-60_000))}\n`)
    rmSync(registry())
    symlinkSync(outside, registry())
    expect(captureFact(ending('toolu_01'), worktree, now)).toMatchObject({ accepted: false })
    expect(existsSync(factsPath)).toBe(false)
    expect(readFileSync(outside, 'utf8')).toBe(`${startLine('toolu_01', at(-60_000))}\n`)
  })

  // Valid marks that overlap nothing (ends of a run with no start), a few bytes under the ceiling.
  it('writes no line when the registry is too full for the end of the run', () => {
    captureFact(starting('toolu_01'), worktree, at(-60_000))
    const filler = `${endLine('toolu_09', at(-70_000))}\n`
    appendFileSync(registry(), filler.repeat(Math.floor((MAX_TEXT_LENGTH - 200) / filler.length)))
    while (statSync(registry()).size + filler.length <= MAX_TEXT_LENGTH) appendFileSync(registry(), filler)
    expect(captureFact(ending('toolu_01'), worktree, now)).toMatchObject({ accepted: false })
    expect(existsSync(factsPath)).toBe(false)
  })
})
