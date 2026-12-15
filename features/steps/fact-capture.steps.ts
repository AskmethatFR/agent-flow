import assert from 'node:assert/strict'
import { type SpawnSyncReturns, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Given, Then, When } from '@cucumber/cucumber'
import { MAX_TEXT_LENGTH, checkContractFile } from '@agent-flow/core/contracts'
import { readTestReport } from '@agent-flow/core/snapshot'

// The When step and the cleanup are those of contract-check.steps.ts: the two files share the
// World fields root, worktree, status, stdout and stderr.
type FactCaptureWorld = {
  root: string
  worktree: string
  status: number | null
  stdout: string
  stderr: string
  agentFlowBefore?: readonly string[] | null
  // The failures a red report must leave on its line; none on a line of a green report.
  expectedFailures?: readonly { readonly test: string; readonly fingerprint: string }[]
}

const attachedVitestLine = JSON.stringify({
  at: '2026-11-23T12:00:00.000Z',
  tool: 'vitest',
  step: '1',
  attachment: 'role',
  role: 'dev-a',
  roleFrom: 'agent',
  passed: 1791,
  total: 1791,
  failedSuites: 0,
})

const unattachedStrykerLine = JSON.stringify({
  at: '2026-11-23T12:05:00.000Z',
  tool: 'stryker',
  step: null,
  attachment: 'unattached',
  role: null,
  roleFrom: null,
  detected: 47,
  surviving: 1,
})

Given(
  'a worktree whose .agent-flow holds a valid verified-facts.jsonl and a stray verified-facts.json',
  function (this: FactCaptureWorld): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'fact-capture-')))
    this.worktree = join(this.root, 'worktree')
    const directory = join(this.worktree, '.agent-flow')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'verified-facts.jsonl'), `${attachedVitestLine}\n${unattachedStrykerLine}\n`)
    writeFileSync(join(directory, 'verified-facts.json'), '{}')
  },
)

const failureText = 'AssertionError: expected 1 to be 2 at /home/runner/work/secret/path.test.ts:42'

Given(
  'a worktree whose .agent-flow holds a verified-facts.jsonl whose second line carries {string} with a failure text',
  function (this: FactCaptureWorld, key: string): void {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), 'fact-capture-')))
    this.worktree = join(this.root, 'worktree')
    const directory = join(this.worktree, '.agent-flow')
    mkdirSync(directory, { recursive: true })
    const carrying = JSON.stringify({ ...JSON.parse(unattachedStrykerLine), [key]: [failureText] })
    writeFileSync(join(directory, 'verified-facts.jsonl'), `${attachedVitestLine}\n${carrying}\n`)
  },
)

Then(
  'it reports one error naming verified-facts.jsonl, line {int} and the key {string} as not allowed, and exits with status {int}',
  function (this: FactCaptureWorld, line: number, key: string, status: number): void {
    assert.equal(this.status, status)
    assert.equal(this.stdout, '')
    const report = JSON.parse(this.stderr)
    assert.deepEqual(report.errors, [{ file: 'verified-facts.jsonl', location: line, field: key, message: 'is not allowed' }])
  },
)

const repo = fileURLToPath(new URL('../../', import.meta.url))
const factHook = join(repo, 'capture/claude-code/src/fact-capture/hook.ts')
const factsPathOf = (world: FactCaptureWorld): string => join(world.worktree, '.agent-flow', 'verified-facts.jsonl')

const planWithStepsInProgress = (world: FactCaptureWorld, inProgress: readonly (readonly [id: string, role: string])[]): void => {
  world.root = realpathSync(mkdtempSync(join(tmpdir(), 'fact-capture-')))
  world.worktree = join(world.root, 'worktree')
  mkdirSync(join(world.worktree, '.agent-flow'), { recursive: true })
  const steps = inProgress.map(([id, role]) => ({
    id,
    title: `${role}: work on the slice`,
    role,
    status: 'in_progress',
    origin: 'planned',
    startedAt: '2026-11-23T11:00:00.000Z',
    endedAt: null,
  }))
  writeFileSync(
    join(world.worktree, '.agent-flow', 'plan.json'),
    JSON.stringify({ issue: '#128', title: 'Vitest fact capture', steps }),
  )
}

Given('a plan whose step {string} is in progress for the role {word}', function (this: FactCaptureWorld, id: string, role: string): void {
  planWithStepsInProgress(this, [[id, role]])
})

Given(
  'a plan whose steps {string} for the role {word} and {string} for the role {word} are in progress',
  function (this: FactCaptureWorld, firstId: string, firstRole: string, secondId: string, secondRole: string): void {
    planWithStepsInProgress(this, [
      [firstId, firstRole],
      [secondId, secondRole],
    ])
  },
)

Given('a plan whose steps are all not started', function (this: FactCaptureWorld): void {
  planWithStepsInProgress(this, [])
})

// The host delivers a passing run as PostToolUse and a failing one as PostToolUseFailure
// (docs/technical/decisions/evidence/verified-facts/capture-128/run.txt).
const endedEventOf = (outcome: string): object =>
  outcome === 'passing'
    ? {
        hook_event_name: 'PostToolUse',
        tool_response: { stdout: 'JSON report written', stderr: '', interrupted: false, isImage: false, noOutputExpected: false },
      }
    : { hook_event_name: 'PostToolUseFailure', error: 'Exit code 1', is_interrupt: false }

// An interrupted run is a failing one whose is_interrupt is true: the host's stand-in for
// tool_response.interrupted (docs/technical/decisions/evidence/verified-facts/capture-128/run.txt H2).
const interruptOf = (outcome: string): object => (outcome === 'interrupted' ? { is_interrupt: true } : {})

const reportPathOf = (world: FactCaptureWorld): string => join(world.worktree, 'reports', 'vitest', 'vitest.json')

const writeReport = (
  world: FactCaptureWorld,
  passed: number,
  total: number,
  assertionResults: readonly object[] = [],
  message = '',
): void => {
  mkdirSync(join(world.worktree, 'reports', 'vitest'), { recursive: true })
  const failed = total - passed
  writeFileSync(
    reportPathOf(world),
    JSON.stringify({
      numTotalTests: total,
      numPassedTests: passed,
      numFailedTests: failed,
      numFailedTestSuites: failed === 0 ? 0 : 1,
      testResults: [{ name: 'tests/a.test.ts', message, assertionResults }],
    }),
  )
}

// The main session's events carry no agent_type (docs/technical/decisions/verified-facts.md S12 (a)).
// The hook reads its own clock as the end of the run, so a report written just before the spawn is
// inside [end - duration_ms, end]. The hook starts some 110 ms after the spawn on an idle machine,
// seconds under CPU oversubscription: a run that must leave a fact lasts far longer than that.
const freshRunDuration = 60_000

// The hook keeps its host state under the home: each spawned hook gets a home inside the scenario's
// root, never the real one.
const homeOf = (world: FactCaptureWorld): string => join(world.root, 'home')

const spawnEvent = (world: FactCaptureWorld, event: object): void => {
  mkdirSync(homeOf(world), { recursive: true })
  const result = spawnSync(join(repo, 'node_modules/.bin/tsx'), [factHook], {
    cwd: world.worktree,
    input: JSON.stringify(event),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: world.worktree, HOME: homeOf(world) },
  })
  assert.equal(result.status, 0)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
  // The last event's outcome, for the Then steps that state it.
  world.status = result.status
  world.stdout = result.stdout
  world.stderr = result.stderr
}

const spawnHook = (
  world: FactCaptureWorld,
  agentType: string | undefined,
  command: string,
  outcome: string,
  durationMs: number,
): void => {
  const run = {
    cwd: world.worktree,
    agent_id: 'a1b2c3',
    agent_type: agentType,
    tool_name: 'Bash',
    tool_input: { command, description: 'Run vitest' },
    // Each run has its own id: a second end of one run leaves no line.
    tool_use_id: `toolu_${randomUUID()}`,
  }
  // A run ends only if it was started: the host sends its PreToolUse first (S18).
  spawnEvent(world, { hook_event_name: 'PreToolUse', ...run })
  spawnEvent(world, { ...endedEventOf(outcome), ...interruptOf(outcome), ...run, duration_ms: durationMs })
}

const runVitest = (
  world: FactCaptureWorld,
  agentType: string | undefined,
  command: string,
  outcome: string,
  passed: number,
  total: number,
): void => {
  writeReport(world, passed, total)
  spawnHook(world, agentType, command, outcome, freshRunDuration)
}

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

// The report is prepared, then a second passes before the run is observed: longer than the
// 631 ms the run lasts, so a report of this step cannot have been written during it.
const pauseBeforeRun = 1000

const preparations: Record<string, (world: FactCaptureWorld) => void> = {
  'written before the run': () => {},
  // The mtime is set 700 ms ahead, inside the run to come; the ctime stays at this step's instant.
  'mtime moved into the run, changed before the run': (world) => {
    const mtime = new Date(Date.now() + 700)
    utimesSync(reportPathOf(world), mtime, mtime)
  },
}

Given(
  'a vitest report of {int} of {int} tests passed, {string}',
  function (this: FactCaptureWorld, passed: number, total: number, state: string): void {
    const prepare = preparations[state]
    assert.ok(prepare, `unknown report state ${state}`)
    writeReport(this, passed, total)
    prepare(this)
    sleep(pauseBeforeRun)
  },
)

When(
  'a subagent of type {string} runs {string} and it ends {word}, after {int} ms',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string, durationMs: number): void {
    spawnHook(this, agentType, command, outcome, durationMs)
  },
)

When(
  'a subagent of type {string} runs {string} and it ends {word}, {int} of {int} tests passed',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string, passed: number, total: number): void {
    runVitest(this, agentType, command, outcome, passed, total)
  },
)

When(
  'the main session runs {string} and it ends {word}, {int} of {int} tests passed',
  function (this: FactCaptureWorld, command: string, outcome: string, passed: number, total: number): void {
    runVitest(this, undefined, command, outcome, passed, total)
  },
)

// #131: cucumber-js and Stryker write their JSON reports at their own fixed paths.
const reportPaths: Record<string, string> = {
  'cucumber-js': 'reports/cucumber/cucumber.json',
  stryker: 'reports/mutation/mutation.json',
}

const writeToolReport = (world: FactCaptureWorld, tool: string, text: string): void => {
  const path = reportPaths[tool]
  assert.ok(path, `unknown tool ${tool}`)
  mkdirSync(join(world.worktree, path, '..'), { recursive: true })
  writeFileSync(join(world.worktree, path), text)
}

// A cucumber-js JSON report: a scenario passes when each of its steps passed.
const cucumberReport = (passed: number, total: number): string => {
  const scenario = (status: string) => ({ name: 'a scenario', steps: [{ name: 'a step', result: { status } }] })
  const elements = Array.from({ length: total }, (_, index) => scenario(index < passed ? 'passed' : 'failed'))
  return JSON.stringify([{ uri: 'features/a.feature', elements }])
}

// A Stryker mutation-testing-elements report: Killed mutants are detected, Survived ones surviving.
const strykerReport = (detected: number, surviving: number): string => {
  const mutant = (status: string, index: number) => ({ id: String(index), mutatorName: 'BooleanLiteral', replacement: 'false', status })
  const statuses = [...Array<string>(detected).fill('Killed'), ...Array<string>(surviving).fill('Survived')]
  return JSON.stringify({
    schemaVersion: '1.0',
    thresholds: { high: 80, low: 60 },
    files: { 'core/src/a.ts': { language: 'typescript', source: '', mutants: statuses.map(mutant) } },
  })
}

When(
  'a subagent of type {string} runs {string} and it ends {word}, {int} of {int} scenarios passed',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string, passed: number, total: number): void {
    writeToolReport(this, 'cucumber-js', cucumberReport(passed, total))
    spawnHook(this, agentType, command, outcome, freshRunDuration)
  },
)

When(
  'a subagent of type {string} runs {string} and it ends {word}, {int} mutants detected and {int} surviving',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string, detected: number, surviving: number): void {
    writeToolReport(this, 'stryker', strykerReport(detected, surviving))
    spawnHook(this, agentType, command, outcome, freshRunDuration)
  },
)

// S11: a report that would be read whole if it were in the bound, padded with trailing spaces (still
// valid JSON) to the given length, so only its size can refuse it.
const reportsInTheBound: Record<string, string> = {
  'cucumber-js': cucumberReport(3, 3),
  stryker: strykerReport(47, 1),
}

When(
  'a subagent of type {string} runs {string} and it ends {word}, its {word} report {int} characters long',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string, tool: string, size: number): void {
    const report = reportsInTheBound[tool]
    assert.ok(report, `unknown tool ${tool}`)
    writeToolReport(this, tool, report.padEnd(size, ' '))
    spawnHook(this, agentType, command, outcome, freshRunDuration)
  },
)

// The only line of verified-facts.jsonl, without its instant, once its instant is checked.
const onlyLineOf = (world: FactCaptureWorld): Record<string, unknown> => {
  assert.equal(existsSync(factsPathOf(world)), true, 'verified-facts.jsonl holds the line')
  const lines = readFileSync(factsPathOf(world), 'utf8').split('\n')
  assert.equal(lines.length, 2, 'one line ending with a newline')
  assert.equal(lines[1], '')
  const { at, ...rest } = JSON.parse(lines[0] as string)
  assert.match(at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  return rest
}

Then(
  'verified-facts.jsonl holds one {word} line on step {string}, attachment {word}, role {word}, roleFrom {word}, with {int} passed of {int} and {int} failed suites',
  function (
    this: FactCaptureWorld,
    tool: string,
    step: string,
    attachment: string,
    role: string,
    roleFrom: string,
    passed: number,
    total: number,
    failedSuites: number,
  ): void {
    assert.deepEqual(onlyLineOf(this), { tool, step, attachment, role: nullable(role), roleFrom: nullable(roleFrom), passed, total, failedSuites })
  },
)

Then(
  'verified-facts.jsonl holds one {word} line on step {string}, attachment {word}, role {word}, roleFrom {word}, with {int} detected and {int} surviving',
  function (
    this: FactCaptureWorld,
    tool: string,
    step: string,
    attachment: string,
    role: string,
    roleFrom: string,
    detected: number,
    surviving: number,
  ): void {
    assert.deepEqual(onlyLineOf(this), { tool, step, attachment, role: nullable(role), roleFrom: nullable(roleFrom), detected, surviving })
  },
)

// A red vitest report as the reporter writes it: each failed assertion carries its failure messages.
const reportFailureText = 'AssertionError: expected 1 to be 2 at /home/runner/work/report-marker/path.test.ts:7'

When(
  'a subagent of type {string} runs {string} and it ends {word}, {int} of {int} tests passed, the report carrying failure messages',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string, passed: number, total: number): void {
    const failedAssertion = {
      ancestorTitles: [],
      fullName: 'a fails',
      status: 'failed',
      title: 'a fails',
      failureMessages: [reportFailureText],
    }
    writeReport(this, passed, total, [failedAssertion], reportFailureText)
    // verified-fact:2 (slice S21): the failed test is kept as its id and the fingerprint of its message.
    // S24: the fingerprint is taken over the normalised message, the file-like path becoming <path>.
    const normalisedFailureText = 'AssertionError: expected 1 to be 2 at <path>'
    const fingerprint = createHash('sha256').update(normalisedFailureText).digest('hex').slice(0, 32)
    this.expectedFailures = [{ test: 'tests/a.test.ts > a fails', fingerprint }]
    spawnHook(this, agentType, command, outcome, freshRunDuration)
  },
)

// A cucumber-js JSON report is a top-level array of features (core/src/snapshot/test-report.ts).
When(
  'a subagent of type {string} runs {string} and it ends {word}, with a cucumber-shaped report',
  function (this: FactCaptureWorld, agentType: string, command: string, outcome: string): void {
    mkdirSync(join(this.worktree, 'reports', 'vitest'), { recursive: true })
    const step = { name: 'a step', result: { status: 'failed', error_message: reportFailureText } }
    writeFileSync(reportPathOf(this), JSON.stringify([{ uri: 'a.feature', elements: [{ steps: [step] }] }]))
    spawnHook(this, agentType, command, outcome, freshRunDuration)
  },
)

const decisionsLine = JSON.stringify({
  at: '2026-11-23T11:30:00.000Z',
  step: '1',
  role: 'qa',
  kind: 'decision',
  title: 'Keep the counts only',
  why: 'A fact must not carry failure text',
  confidence: 'high',
})

const decisionsPathOf = (world: FactCaptureWorld): string => join(world.worktree, '.agent-flow', 'decisions.jsonl')

Given('a decisions.jsonl holding one valid line', function (this: FactCaptureWorld): void {
  writeFileSync(decisionsPathOf(this), `${decisionsLine}\n`)
})

Then('that line carries none of the failure text, the report source or the run output', function (this: FactCaptureWorld): void {
  const content = readFileSync(factsPathOf(this), 'utf8')
  assert.ok(!content.includes(reportFailureText), 'the failure text reached the fact')
  assert.ok(!content.includes('report-marker'), 'a fragment of the failure text reached the fact')
  assert.ok(!content.includes('source'), 'the report source reached the fact')
  assert.ok(!content.includes('JSON report written'), 'the run output reached the fact')
})

Then('decisions.jsonl is byte-identical to what it was', function (this: FactCaptureWorld): void {
  assert.equal(readFileSync(decisionsPathOf(this), 'utf8'), `${decisionsLine}\n`)
})

const outsidePathOf = (world: FactCaptureWorld): string => join(world.root, 'outside.jsonl')
const outsideContent = 'a file outside the worktree\n'

Given('a verified-facts.jsonl that is a link to a file outside the worktree', function (this: FactCaptureWorld): void {
  writeFileSync(outsidePathOf(this), outsideContent)
  symlinkSync(outsidePathOf(this), factsPathOf(this))
})

Then('the file outside the worktree is byte-identical to what it was', function (this: FactCaptureWorld): void {
  assert.equal(readFileSync(outsidePathOf(this), 'utf8'), outsideContent)
})

// Valid lines (the contract accepts the file), a few bytes under the ceiling: one more fact line
// does not fit. The content is kept to compare after the run.
const nearlyFullFacts = `${attachedVitestLine}\n`.repeat(Math.floor((MAX_TEXT_LENGTH - 100) / (attachedVitestLine.length + 1)))

Given('a verified-facts.jsonl of valid lines, too full for one more line', function (this: FactCaptureWorld): void {
  writeFileSync(factsPathOf(this), nearlyFullFacts)
})

Then('verified-facts.jsonl is byte-identical to what it was', function (this: FactCaptureWorld): void {
  assert.equal(readFileSync(factsPathOf(this), 'utf8'), nearlyFullFacts)
})

const launcher = join(repo, 'capture/shared/bin/agent-flow-check.mjs')

Then('the contract check accepts the worktree', function (this: FactCaptureWorld): void {
  const result = spawnSync(process.execPath, [launcher, this.worktree], { cwd: this.root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { checked: ['decisions.jsonl', 'plan.json', 'verified-facts.jsonl'] })
  assert.equal(result.stderr, '')
})

// A role that the host did not observe is written as null in the file; the feature writes it "null".
const nullable = (word: string): string | null => (word === 'null' ? null : word)

Then(
  'verified-facts.jsonl holds one line on step {string}, attachment {word}, role {word}, roleFrom {word}, with {int} passed of {int} and {int} failed suites',
  function (
    this: FactCaptureWorld,
    step: string,
    attachment: string,
    role: string,
    roleFrom: string,
    passed: number,
    total: number,
    failedSuites: number,
  ): void {
    assert.deepEqual(onlyLineOf(this), {
      tool: 'vitest',
      step,
      attachment,
      role: nullable(role),
      roleFrom: nullable(roleFrom),
      passed,
      total,
      failedSuites,
      ...(this.expectedFailures === undefined ? {} : { failures: this.expectedFailures }),
    })
  },
)

Then(
  'verified-facts.jsonl holds two lines in run order, on step {string}, the first with {int} passed of {int} and {int} failed suites, the second with {int} passed of {int} and {int} failed suites',
  function (
    this: FactCaptureWorld,
    step: string,
    firstPassed: number,
    firstTotal: number,
    firstFailedSuites: number,
    secondPassed: number,
    secondTotal: number,
    secondFailedSuites: number,
  ): void {
    const content = readFileSync(factsPathOf(this), 'utf8')
    assert.ok(content.endsWith('\n'), 'the file ends with a newline')
    const lines = content.slice(0, -1).split('\n')
    assert.equal(lines.length, 2, 'exactly two lines, none empty')
    const facts = lines.map((line) => JSON.parse(line))
    const withoutAt = ({ at: _at, ...rest }: Record<string, unknown>): Record<string, unknown> => rest
    const expected = (passed: number, total: number, failedSuites: number): Record<string, unknown> => ({
      tool: 'vitest',
      step,
      attachment: 'role',
      role: 'qa',
      roleFrom: 'host',
      passed,
      total,
      failedSuites,
    })
    assert.deepEqual(facts.map(withoutAt), [
      expected(firstPassed, firstTotal, firstFailedSuites),
      expected(secondPassed, secondTotal, secondFailedSuites),
    ])
    assert.ok(facts[0].at <= facts[1].at, 'the second line was written after the first')
  },
)

Then(
  'verified-facts.jsonl holds one line on no step, attachment unattached, role {word}, roleFrom {word}, with {int} passed of {int} and {int} failed suites',
  function (
    this: FactCaptureWorld,
    role: string,
    roleFrom: string,
    passed: number,
    total: number,
    failedSuites: number,
  ): void {
    assert.equal(existsSync(factsPathOf(this)), true, 'verified-facts.jsonl holds the unattached line')
    const lines = readFileSync(factsPathOf(this), 'utf8').split('\n')
    assert.equal(lines.length, 2, 'one line ending with a newline')
    assert.equal(lines[1], '')
    const { at, ...rest } = JSON.parse(lines[0] as string)
    assert.match(at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    assert.deepEqual(rest, {
      tool: 'vitest',
      step: null,
      attachment: 'unattached',
      role: nullable(role),
      roleFrom: nullable(roleFrom),
      passed,
      total,
      failedSuites,
    })
  },
)

Then('verified-facts.jsonl holds no line', function (this: FactCaptureWorld): void {
  assert.equal(existsSync(factsPathOf(this)), false, 'verified-facts.jsonl was written')
})

Then('the whole verified-facts.jsonl passes the contract check', function (this: FactCaptureWorld): void {
  assert.deepEqual(checkContractFile('verified-facts.jsonl', readFileSync(factsPathOf(this), 'utf8')), { accepted: true })
})

Then('the failure text appears in neither its output nor its error output', function (this: FactCaptureWorld): void {
  assert.ok(!this.stdout.includes(failureText), 'the failure text reached stdout')
  assert.ok(!this.stderr.includes(failureText), 'the failure text reached stderr')
})

Then(
  'it reports one error, for verified-facts.json not being a contract file, and exits with status 1',
  function (this: FactCaptureWorld): void {
    assert.equal(this.status, 1)
    assert.equal(this.stdout, '')
    const report = JSON.parse(this.stderr)
    assert.deepEqual(report.errors, [
      { file: '.agent-flow', location: 'verified-facts.json', field: null, message: 'is not a contract file' },
    ])
  },
)

// S15: the hook runs as capture/claude-code/settings.json registers it, through sh, with the event on stdin.
const vitestCommand = 'npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json'

const registeredFactCommand = (event: string): string => {
  const settings = JSON.parse(readFileSync(join(repo, 'capture/claude-code/settings.json'), 'utf8')) as {
    hooks: Record<string, { matcher: string; hooks: { command: string }[] }[]>
  }
  const commands = (settings.hooks[event] ?? [])
    .filter((entry) => entry.matcher === 'Bash')
    .flatMap((entry) => entry.hooks.map((hook) => hook.command))
    .filter((command) => command.includes('fact-capture/hook.ts'))
  assert.equal(commands.length, 1, `one fact hook is registered on Bash for ${event}`)
  return commands[0] as string
}

const runRegistered = (world: FactCaptureWorld, event: string, payload: object): SpawnSyncReturns<string> =>
  spawnSync('sh', ['-c', registeredFactCommand(event)], {
    cwd: world.worktree,
    input: JSON.stringify(payload),
    timeout: 10_000,
    encoding: 'utf8',
    env: { ...process.env, AGENT_FLOW_HOME: repo, CLAUDE_PROJECT_DIR: world.worktree, HOME: homeOf(world) },
  })

const contractInvalidPlan = JSON.stringify({
  issue: '#128',
  title: 'Vitest fact capture',
  steps: [{ id: '1', title: 'qa: work', role: 'qa', status: 'started', origin: 'planned', startedAt: null, endedAt: null }],
})

const worktreeStates: Record<string, (worktree: string) => void> = {
  'with no plan.json': (worktree) => mkdirSync(join(worktree, '.agent-flow'), { recursive: true }),
  'with a contract-invalid plan.json': (worktree) => {
    mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
    writeFileSync(join(worktree, '.agent-flow', 'plan.json'), contractInvalidPlan)
  },
  'with no .agent-flow': () => {},
}

Given('a worktree in the state {string}', function (this: FactCaptureWorld, state: string): void {
  this.root = realpathSync(mkdtempSync(join(tmpdir(), 'fact-capture-')))
  this.worktree = join(this.root, 'worktree')
  mkdirSync(this.worktree, { recursive: true })
  const prepare = worktreeStates[state]
  assert.ok(prepare, `unknown worktree state ${state}`)
  prepare(this.worktree)
})

Given('a fresh vitest report of {int} of {int} tests passed', function (this: FactCaptureWorld, passed: number, total: number): void {
  writeReport(this, passed, total)
})

// The sorted entries of .agent-flow, or null when the directory does not exist.
const agentFlowListingOf = (world: FactCaptureWorld): readonly string[] | null => {
  const directory = join(world.worktree, '.agent-flow')
  return existsSync(directory) ? readdirSync(directory).sort() : null
}

// The run starts (the registered PreToolUse) before it ends (the registered end event of its outcome):
// without the start the hook writes nothing, so the scenario would pass for any worktree state.
When('the fact hook runs through its registered command on a {word} vitest run', function (this: FactCaptureWorld, outcome: string): void {
  this.agentFlowBefore = agentFlowListingOf(this)
  mkdirSync(homeOf(this), { recursive: true })
  const run = {
    cwd: this.worktree,
    agent_id: 'a1b2c3',
    agent_type: 'qa',
    tool_name: 'Bash',
    tool_input: { command: vitestCommand, description: 'Run vitest' },
    tool_use_id: 'toolu_01',
  }
  const start = runRegistered(this, 'PreToolUse', { hook_event_name: 'PreToolUse', ...run })
  assert.equal(start.status, 0, start.stderr)
  const ended = endedEventOf(outcome) as { hook_event_name: string }
  const result = runRegistered(this, ended.hook_event_name, { ...ended, ...run, duration_ms: freshRunDuration })
  this.status = result.status
  this.stdout = result.stdout
  this.stderr = result.stderr
})

Then('nothing is created under .agent-flow', function (this: FactCaptureWorld): void {
  assert.deepEqual(agentFlowListingOf(this), this.agentFlowBefore, '.agent-flow changed')
  assert.equal(existsSync(factsPathOf(this)), false, 'verified-facts.jsonl was written')
})

Then('the hook exits with status 0 and prints nothing on stdout or stderr', function (this: FactCaptureWorld): void {
  assert.equal(this.status, 0)
  assert.equal(this.stdout, '')
  assert.equal(this.stderr, '')
})

// S17: each run has its own tool_use_id and its own report counts, so a line names the run that left it.
const runCounts: Record<string, readonly [number, number]> = { '1': [3, 3], '2': [4, 4] }

const runEventOf = (world: FactCaptureWorld, run: string): object => ({
  cwd: world.worktree,
  agent_id: 'a1b2c3',
  agent_type: 'qa',
  tool_name: 'Bash',
  tool_input: { command: vitestCommand, description: 'Run vitest' },
  tool_use_id: `toolu_0${run}`,
})

// A start is the host's PreToolUse of the run; an end writes the run's report, then its PostToolUse.
When(
  'two vitest runs of the worktree go through the hook in the order {string}',
  function (this: FactCaptureWorld, order: string): void {
    for (const event of order.split(', ')) {
      const [kind, run] = event.split(' ') as [string, string]
      const counts = runCounts[run]
      assert.ok(counts, `unknown run ${run}`)
      if (kind === 'start') {
        spawnEvent(this, { hook_event_name: 'PreToolUse', ...runEventOf(this, run) })
      } else {
        assert.equal(kind, 'end', `unknown event ${event}`)
        writeReport(this, ...counts)
        spawnEvent(this, { ...endedEventOf('passing'), ...runEventOf(this, run), duration_ms: freshRunDuration })
      }
    }
  },
)

// S18: the end of a run arrives with no PreToolUse before it.
When('a vitest run of the worktree ends through the hook with no start registered', function (this: FactCaptureWorld): void {
  writeReport(this, ...(runCounts['1'] as readonly [number, number]))
  spawnEvent(this, { ...endedEventOf('passing'), ...runEventOf(this, '1'), duration_ms: freshRunDuration })
})

Then(
  'verified-facts.jsonl holds the lines of the runs {string}, in that order',
  function (this: FactCaptureWorld, written: string): void {
    if (written === 'none') {
      assert.equal(existsSync(factsPathOf(this)), false, 'verified-facts.jsonl was written')
      return
    }
    const content = readFileSync(factsPathOf(this), 'utf8')
    assert.ok(content.endsWith('\n'), 'the file ends with a newline')
    const counts = content
      .slice(0, -1)
      .split('\n')
      .map((line) => {
        const { passed, total } = JSON.parse(line)
        return [passed, total]
      })
    assert.deepEqual(counts, written.split(', ').map((run) => runCounts[run]))
  },
)

// S19: the host record is verified-facts.jsonl in the state folder of the worktree realpath.
const recordPathOf = (world: FactCaptureWorld): string =>
  join(
    homeOf(world),
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(realpathSync(world.worktree)).digest('hex'),
    'verified-facts.jsonl',
  )

Then('the host record holds the same two lines as verified-facts.jsonl, in the same order', function (this: FactCaptureWorld): void {
  const facts = readFileSync(factsPathOf(this), 'utf8')
  assert.equal(facts.split('\n').length, 3, 'two lines, each ending with a newline')
  assert.equal(readFileSync(recordPathOf(this), 'utf8'), facts)
})

Then('the host record holds that line', function (this: FactCaptureWorld): void {
  const facts = readFileSync(factsPathOf(this), 'utf8')
  assert.equal(facts.split('\n').length, 2, 'one line ending with a newline')
  assert.equal(readFileSync(recordPathOf(this), 'utf8'), facts)
})

// #262 S20: the npm scripts write the reports at the fixed paths the capture hook reads, so the
// agent runs them plain, with no flag. The scripts run at the repository root: the tool
// configuration they run (vitest.config.ts, cucumber.js) lives there and reports/ is git-ignored.
// The inner bdd run takes a tag expression that keeps the run inside this feature and on S1, so
// the scenario does not re-enter itself: `npm run bdd` runs the whole suite. The report of each
// run is removed first, so its creation is proven, and read right away: the outer cucumber run
// writes its own report only at its end.
const vitestReportPath = join(repo, 'reports', 'vitest', 'vitest.json')
const cucumberReportPath = join(repo, 'reports', 'cucumber', 'cucumber.json')

const runNpmScript = (args: readonly string[], reportPath: string): void => {
  rmSync(reportPath, { force: true })
  const result = spawnSync('npm', args, { cwd: repo, encoding: 'utf8', timeout: 300_000 })
  assert.equal(result.status, 0, result.stderr)
}

Given('npm test has run at the repository root', (): void => {
  runNpmScript(['test'], vitestReportPath)
})

When('npm run bdd runs at the repository root on the tag {string}', (tag: string): void => {
  runNpmScript(['run', 'bdd', '--', '--tags', tag], cucumberReportPath)
})

// The counts the scenario asserts over each report at the fixed path: a helper refuses with null
// whatever report the tool configuration did not write. features/support/fact-capture-steps.test.ts
// pins the rule over reports the scenario never sees.
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const parsedOf = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const vitestReportOf = (text: string): Record<string, unknown> | null => {
  const document = parsedOf(text)
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return null
  return document as Record<string, unknown>
}

export const vitestCountsOf = (text: string): { readonly passed: number; readonly total: number } | null => {
  const record = vitestReportOf(text)
  if (record === null) return null
  const counts = [record.numTotalTests, record.numPassedTests, record.numFailedTests, record.numFailedTestSuites]
  if (!counts.every(isCount)) return null
  const [total, passed, failedTests, failedSuites] = counts as [number, number, number, number]
  // The fields core's reader reads (core/src/snapshot/test-report.ts vitestReportOf), over a run
  // that passed: a fact is only ever left by a passing run at these counts.
  const refusals = [failedTests !== 0, failedSuites !== 0, record.success !== true, total === 0, passed !== total]
  if (refusals.includes(true)) return null
  return { passed, total }
}

const elementsOfFeature = (feature: unknown): readonly unknown[] | null => {
  if (typeof feature !== 'object' || feature === null || !Array.isArray((feature as { elements?: unknown }).elements)) return null
  return (feature as { elements: readonly unknown[] }).elements
}

const didFailOfScenario = (element: unknown): boolean | null => {
  if (typeof element !== 'object' || element === null || !Array.isArray((element as { steps?: unknown }).steps)) return null
  // A scenario passes when each of its steps passed, as the capture reader counts it.
  const steps = (element as { steps: readonly unknown[] }).steps
  return steps.some((step) => (step as { result?: { status?: unknown } })?.result?.status !== 'passed')
}

export const cucumberScenarioCountsOf = (text: string): { readonly scenarios: number; readonly failed: number } | null => {
  const document = parsedOf(text)
  if (!Array.isArray(document)) return null
  const scenarios: unknown[] = []
  for (const feature of document) {
    const elements = elementsOfFeature(feature)
    if (elements === null) return null
    scenarios.push(...elements)
  }
  const didFail = scenarios.map(didFailOfScenario)
  if (didFail.includes(null)) return null
  return { scenarios: scenarios.length, failed: didFail.filter((failed) => failed === true).length }
}

// Capture reads each report at its fixed path through core's own reader (fact-append.ts parses
// with readTestReport). The cucumber report of the tagged run is small and asserted through that
// reader. The full-suite vitest report is over the reader's size bound (MAX_TEXT_LENGTH), so it is
// asserted on the fields the reader reads, and its capture outcome is pinned by #262 S5, not here.
Then('reports\\/vitest\\/vitest.json exists at the fixed path and holds the vitest report capture reads', (): void => {
  assert.equal(existsSync(vitestReportPath), true, 'the npm script did not write the report')
  const counts = vitestCountsOf(readFileSync(vitestReportPath, 'utf8'))
  assert.ok(counts, 'the report at the fixed path is not the vitest report capture reads')
  assert.ok(counts.total > 0, 'the suite ran no test')
})

Then('reports\\/cucumber\\/cucumber.json exists at the fixed path and holds the cucumber report capture reads', (): void => {
  assert.equal(existsSync(cucumberReportPath), true, 'the npm script did not write the report')
  const text = readFileSync(cucumberReportPath, 'utf8')
  const counts = cucumberScenarioCountsOf(text)
  assert.ok(counts, 'the report at the fixed path is not the cucumber report capture reads')
  assert.ok(counts.scenarios > 0, 'the tagged run ran no scenario')
  assert.equal(counts.failed, 0)
  const parsed = readTestReport(text)
  if (!parsed.accepted) assert.fail(parsed.message)
  assert.equal(parsed.report.source, 'cucumber-js')
  assert.equal(parsed.report.total, counts.scenarios)
  assert.equal(parsed.report.passed, counts.scenarios)
  assert.equal(parsed.report.failedSuites, 0)
})

Then('the reports folder stays git-ignored', (): void => {
  const result = spawnSync('git', ['check-ignore', 'reports/vitest/vitest.json', 'reports/cucumber/cucumber.json'], {
    cwd: repo,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, 'a report path is not git-ignored')
  assert.deepEqual(result.stdout.trim().split('\n').sort(), ['reports/cucumber/cucumber.json', 'reports/vitest/vitest.json'])
})

// #262 S21 (AC6): the plan-steps rule's example test command must be one capture accepts, so the
// rule text and the grammar cannot drift: the command is read from the rule at run time, in the
// backticks that follow "as in", and the rule still mandates the role id prefix it names.
const exampleCommandOfRule = (ruleText: string): string => {
  assert.ok(ruleText.includes('`AGENT_FLOW_ROLE=<role-id> `'), 'the rule mandates the role id prefix')
  const example = /as in `([^`]+)`/.exec(ruleText)
  assert.ok(example, 'the rule gives an example command after "as in"')
  return example[1] as string
}

When(
  'the main session runs the example test command from rules\\/plan-steps.md and it ends {word}, {int} of {int} tests passed',
  function (this: FactCaptureWorld, outcome: string, passed: number, total: number): void {
    const ruleText = readFileSync(join(repo, 'rules', 'plan-steps.md'), 'utf8')
    runVitest(this, undefined, exampleCommandOfRule(ruleText), outcome, passed, total)
  },
)
