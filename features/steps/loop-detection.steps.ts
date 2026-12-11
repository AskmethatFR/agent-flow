import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { checkContractFile } from '@agent-flow/core/contracts'
import { createGetSnapshot } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc.ts'
import { stepOf, writePlan } from '../support/panel-host.ts'
import type { Handler, PanelWorld } from '../support/panel-host.ts'
import { passingCiOf } from './passing-ci'

// The plan comes from 'a plan with step {string} in progress' (to-decide-queue.steps.ts): world.root
// is the worktree, removed by the panel-host After hook. The capture runs the real Claude Code hook,
// as fact-capture.steps.ts does.
type LoopWorld = PanelWorld & {
  loopFailure?: { readonly test: string; readonly message: string }
  loopLine?: Record<string, unknown>
  loopLineText?: string
  // S22: the capture home that outlives its Given, so the panel's daemon reads the record under it.
  loopHome?: string
  // The plan steps the rail rows of the mark scenarios are read from.
  steps?: Record<string, unknown>[]
}

const repo = fileURLToPath(new URL('../../', import.meta.url))
const factHook = join(repo, 'capture/claude-code/src/fact-capture/hook.ts')
const command = 'npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json'

// The test the loop scenarios fail with, and the message every one of their runs fails it with: the
// same message keeps one fingerprint across the runs.
const loopTest = 'core/src/drift/loop.test.ts > counts three'
const loopMessage = 'expected 2 to be 3'
// S4's Examples: F1 is loopMessage, F2 a different message of the same test, so the two fingerprint
// differently; `other test run` fails another test in vitest, the loop test absent from the failures
// — the absence that resets (Q3). A cucumber-js run stores no failures field today (#239) and would
// reset a streak by accident, so the absence stays inside the vitest tool.
const loopMessageF2 = 'expected the parser to accept a number'
const s4Messages: Readonly<Record<string, string>> = { F1: loopMessage, F2: loopMessageF2 }
const otherTest = 'b.test.ts > other'
const otherTestMessage = 'expected 1 to be 2'
const testIdSeparator = ' > '

const splitTestId = (test: string): { readonly file: string; readonly name: string } => {
  const at = test.indexOf(testIdSeparator)
  assert.notEqual(at, -1, `the test id ${test} names no file`)
  return { file: test.slice(0, at), name: test.slice(at + testIdSeparator.length) }
}

// A vitest JSON report as the reporter writes it: the file under testResults[].name as an absolute
// path, each test under assertionResults with its fullName, a failed test with its failureMessages.
// passedTitles names the tests the run passes by title: S4's `pass` row must show the loop test
// present and passing, which the generic `passes N` titles never do.
const writeVitestReport = (
  world: LoopWorld,
  total: number,
  failed: readonly { title: string; message: string }[],
  file = 'a.test.ts',
  passedTitles: readonly string[] = [],
): void => {
  const assertion = (title: string, status: string, failureMessages: readonly string[]) => ({
    ancestorTitles: [],
    fullName: title,
    status,
    title,
    failureMessages,
  })
  const named = passedTitles.map((title) => assertion(title, 'passed', []))
  const passing = [
    ...named,
    ...Array.from({ length: total - failed.length - passedTitles.length }, (_, index) => assertion(`passes ${index + 1}`, 'passed', [])),
  ]
  const failing = failed.map(({ title, message }) => assertion(title, 'failed', [message]))
  mkdirSync(join(world.root, 'reports', 'vitest'), { recursive: true })
  writeFileSync(
    join(world.root, 'reports', 'vitest', 'vitest.json'),
    JSON.stringify({
      numTotalTests: total,
      numPassedTests: total - failed.length,
      numFailedTests: failed.length,
      numFailedTestSuites: failed.length === 0 ? 0 : 1,
      testResults: [{ name: join(world.root, file), message: '', assertionResults: [...failing, ...passing] }],
    }),
  )
}

Given(
  'a vitest report with the failing test {string} and the message {string}',
  function (this: LoopWorld, test: string, message: string): void {
    const { file, name } = splitTestId(test)
    this.loopFailure = { test, message }
    writeVitestReport(this, 3, [{ title: name, message }], file)
  },
)

Given('a vitest report with {int} tests, all passed', function (this: LoopWorld, total: number): void {
  writeVitestReport(this, total, [])
})

const spawnEvent = (world: LoopWorld, home: string, event: object): void => {
  const result = spawnSync(join(repo, 'node_modules/.bin/tsx'), [factHook], {
    cwd: world.root,
    input: JSON.stringify(event),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: world.root, HOME: home },
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
}

// The main session runs vitest: a start, then a failing end (the report is red) or a passing one.
const captureRun = (world: LoopWorld, home: string, runCommand: string = command): void => {
  const run = {
    cwd: world.root,
    agent_id: 'a1b2c3',
    tool_name: 'Bash',
    tool_input: { command: runCommand, description: 'Run vitest' },
    tool_use_id: `toolu_${randomUUID()}`,
  }
  const ended =
    world.loopFailure === undefined
      ? { hook_event_name: 'PostToolUse', tool_response: { stdout: '', stderr: '', interrupted: false } }
      : { hook_event_name: 'PostToolUseFailure', error: 'Exit code 1', is_interrupt: false }
  spawnEvent(world, home, { hook_event_name: 'PreToolUse', ...run })
  spawnEvent(world, home, { ...ended, ...run, duration_ms: 60_000 })
}

// The hook's home lives only for the run: no later step reads the host record.
When('the run is captured', function (this: LoopWorld): void {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'loop-detection-home-')))
  try {
    captureRun(this, home)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// The capture home of the loop scenarios: it outlives the Given, so the panel's daemon, wired to the
// real handler with this home, reads the record the hook wrote and confirms the worktree lines
// (drift-approval.steps.ts). The feature's After hook removes the home.
const beginCapture = (world: LoopWorld): string => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'loop-detection-home-')))
  world.loopHome = home
  const getSnapshot = createGetSnapshot({
    io: fs,
    now: () => new Date(),
    ciStatus: passingCiOf('678b2c7355d66c094c072c5dcc2cb8ec26d70c68'),
    home,
  })
  const snapshot: Handler = (input, { paseo }) =>
    getSnapshot(input, paseo.workspaces as WorkspaceSource, paseo.agents as AgentSource)
  world.daemon = { [getSnapshotRpc.name]: snapshot }
  return home
}

After({ tags: '@feature:loop-detection' }, function (this: LoopWorld) {
  if (this.loopHome !== undefined) rmSync(this.loopHome, { recursive: true, force: true })
})

const stepsOfPlan = (world: LoopWorld): Record<string, unknown>[] =>
  (JSON.parse(readFileSync(join(world.root, '.agent-flow', 'plan.json'), 'utf8')) as { steps: Record<string, unknown>[] })
    .steps

// The role a run states to be filed under its step (AGENT_FLOW_ROLE): the step in progress that
// carries that role, so failures on different steps never add up (S7).
const roleOfStep = (world: LoopWorld, id: string): string => {
  const step = stepsOfPlan(world).find((candidate) => candidate.id === id)
  assert.ok(step !== undefined, `no step ${id} in the plan`)
  assert.equal(typeof step.role, 'string', `step ${id} has no role`)
  return step.role as string
}

Given('a plan with steps {string} and {string} in progress', function (this: LoopWorld, first: string, second: string): void {
  this.now = new Date('2026-11-02T12:00:00Z')
  const steps = [
    { ...stepOf(first, 'Wire the parser', 'in_progress', '2026-11-02T09:00:00Z'), role: 'dev-a' },
    { ...stepOf(second, 'Refactor the logger', 'in_progress', '2026-11-02T09:15:00Z'), role: 'qa' },
  ]
  writePlan(this, { issue: '#178', title: 'Loop detection', steps })
  this.steps = steps
})

// Three captured runs on the one step in progress: the hook files every run under it (only-step
// attachment), so the same test fails with the same fingerprint three runs in a row.
Given(
  'three captured runs on {string} in which {string} fails with the same message',
  function (this: LoopWorld, step: string, test: string): void {
    const steps = stepsOfPlan(this)
    this.steps = steps
    assert.deepEqual(
      steps.filter((candidate) => candidate.status === 'in_progress').map((candidate) => candidate.id),
      [step],
      `step ${step} is not the only step in progress`,
    )
    const home = beginCapture(this)
    const { file, name } = splitTestId(test)
    for (let run = 0; run < 3; run += 1) {
      this.loopFailure = { test, message: loopMessage }
      writeVitestReport(this, 3, [{ title: name, message: loopMessage }], file)
      captureRun(this, home)
    }
  },
)

// S5: three runs on the one step in progress, the same test failing with a message each; the table
// writes the ESC character as the six characters \u001b, decoded here before the report is written.
Given(
  'three captured runs on {string} in which the same test fails with the messages {string}, {string} and {string}',
  function (this: LoopWorld, step: string, first: string, second: string, third: string): void {
    this.steps = stepsOfPlan(this)
    assert.deepEqual(
      this.steps.filter((candidate) => candidate.status === 'in_progress').map((candidate) => candidate.id),
      [step],
      `step ${step} is not the only step in progress`,
    )
    const home = beginCapture(this)
    const { file, name } = splitTestId(loopTest)
    for (const message of [first, second, third].map((text) => text.replaceAll('\\u001b', '\u001b'))) {
      this.loopFailure = { test: loopTest, message }
      writeVitestReport(this, 3, [{ title: name, message }], file)
      captureRun(this, home)
    }
  },
)

// S6: a cucumber-js JSON report as the formatter writes it: the feature under uri (relative), each
// scenario with its @scenario tag and steps, the failed step carrying error_message.
const cucumberCommand = 'npx cucumber-js --format json:reports/cucumber/cucumber.json'

const writeCucumberReport = (world: LoopWorld, uri: string, scenario: string, message: string): void => {
  mkdirSync(join(world.root, 'reports', 'cucumber'), { recursive: true })
  writeFileSync(
    join(world.root, 'reports', 'cucumber', 'cucumber.json'),
    JSON.stringify([
      {
        uri,
        elements: [{ tags: [{ name: `@scenario:${scenario}` }], steps: [{ result: { status: 'failed', error_message: message } }] }],
      },
    ]),
  )
}

Given(
  'three captured cucumber-js runs on {string} in which the scenario {string} fails with the same message',
  function (this: LoopWorld, step: string, test: string): void {
    this.steps = stepsOfPlan(this)
    assert.deepEqual(
      this.steps.filter((candidate) => candidate.status === 'in_progress').map((candidate) => candidate.id),
      [step],
      `step ${step} is not the only step in progress`,
    )
    const home = beginCapture(this)
    const at = test.lastIndexOf(':')
    for (let run = 0; run < 3; run += 1) {
      this.loopFailure = { test, message: loopMessage }
      writeCucumberReport(this, test.slice(0, at), test.slice(at + 1), loopMessage)
      captureRun(this, home, cucumberCommand)
    }
    const lines = readFileSync(join(this.root, '.agent-flow', 'verified-facts.jsonl'), 'utf8').split('\n').filter((line) => line !== '')
    assert.equal(lines.length, 3, 'three cucumber-js runs recorded')
    for (const line of lines) assert.equal((JSON.parse(line) as { failures?: { test: string }[] }).failures?.[0]?.test, test)
  },
)

// S4: one captured run per <runs> token through the real hook, on the one step in progress. The
// recorded line count fails the step when a token captured no run, so the Then's absence of the mark
// cannot pass because no fact reached the rail (the S22 barrier F4 guard).
Given(/^the captured runs on "([^"]*)" are (.*)$/, function (this: LoopWorld, step: string, runs: string): void {
  const steps = stepsOfPlan(this)
  this.steps = steps
  assert.deepEqual(
    steps.filter((candidate) => candidate.status === 'in_progress').map((candidate) => candidate.id),
    [step],
    `step ${step} is not the only step in progress`,
  )
  const home = beginCapture(this)
  const { file, name } = splitTestId(loopTest)
  const other = splitTestId(otherTest)
  const tokens = runs.split(',').map((token) => token.trim())
  for (const token of tokens) {
    if (token === 'pass') {
      this.loopFailure = undefined
      writeVitestReport(this, 3, [], file, [name])
    } else if (token === 'other test run') {
      this.loopFailure = { test: otherTest, message: otherTestMessage }
      writeVitestReport(this, 3, [{ title: other.name, message: otherTestMessage }], other.file)
    } else {
      const message = s4Messages[token.slice('fail '.length)]
      assert.ok(message !== undefined, `unknown run ${token} in the S4 Examples`)
      this.loopFailure = { test: loopTest, message }
      writeVitestReport(this, 3, [{ title: name, message }], file)
    }
    captureRun(this, home)
  }
  const recorded = readFileSync(join(this.root, '.agent-flow', 'verified-facts.jsonl'), 'utf8')
  const lines = recorded.split('\n').filter((line) => line !== '')
  assert.equal(lines.length, tokens.length, `${tokens.length} runs captured, ${lines.length} lines recorded`)
  // F2 of the S23 feature barrier: row 3 must reset through a different fingerprint, not through
  // absence, so every `fail` token records one failure and F1 and F2 record different ones.
  const fingerprints = tokens.map((token, index) => {
    const failures = (JSON.parse(lines[index] as string) as { readonly failures?: readonly { readonly fingerprint: string }[] }).failures
    if (token === 'pass') {
      assert.equal(failures, undefined, 'the pass run recorded failures')
      return undefined
    }
    if (token === 'other test run') return undefined
    assert.equal(failures?.length, 1, `the ${token} run recorded ${failures?.length ?? 0} failures`)
    return (failures as readonly { readonly fingerprint: string }[])[0]?.fingerprint
  })
  const [first, , third] = fingerprints
  if (first !== undefined && third !== undefined) assert.notEqual(first, third, 'F1 and F2 recorded the same fingerprint')
})

// The same test fails on each named step in turn: every run states the role of its step, so the hook
// files it under that step.
Given(
  'the same test fails with the same message on {string}, then on {string}, then on {string}',
  function (this: LoopWorld, first: string, second: string, third: string): void {
    const home = beginCapture(this)
    const { file, name } = splitTestId(loopTest)
    for (const id of [first, second, third]) {
      this.loopFailure = { test: loopTest, message: loopMessage }
      writeVitestReport(this, 3, [{ title: name, message: loopMessage }], file)
      captureRun(this, home, `AGENT_FLOW_ROLE=${roleOfStep(this, id)} ${command}`)
    }
  },
)

const onlyLineOf = (world: LoopWorld): Record<string, unknown> => {
  const text = readFileSync(join(world.root, '.agent-flow', 'verified-facts.jsonl'), 'utf8')
  const lines = text.split('\n')
  assert.equal(lines.length, 2, 'one line ending with a newline')
  assert.deepEqual(checkContractFile('verified-facts.jsonl', text), { accepted: true })
  world.loopLineText = lines[0] as string
  world.loopLine = JSON.parse(world.loopLineText)
  return world.loopLine as Record<string, unknown>
}

// A line of version 2 is one that carries the failures field of verified-fact:2.
Then('verified-facts.jsonl holds one new line of version 2 on {string}', function (this: LoopWorld, step: string): void {
  const line = onlyLineOf(this)
  assert.equal(line.tool, 'vitest')
  assert.equal(line.step, step)
  assert.ok(Array.isArray(line.failures), 'the line carries failures')
})

Then('that line holds one failure with the test id and a fingerprint of the message', function (this: LoopWorld): void {
  assert.ok(this.loopFailure !== undefined)
  const fingerprint = createHash('sha256').update(this.loopFailure.message).digest('hex').slice(0, 32)
  assert.deepEqual(this.loopLine?.failures, [{ test: this.loopFailure.test, fingerprint }])
})

Then('that line holds none of the text {string}', function (this: LoopWorld, text: string): void {
  assert.ok(this.loopLineText !== undefined)
  assert.ok(!this.loopLineText.includes(text), 'the message text reached the line')
  assert.ok(!this.loopLineText.includes(this.root), 'the worktree path reached the line')
})

Then('the new line of verified-facts.jsonl holds no failure', function (this: LoopWorld): void {
  const line = onlyLineOf(this)
  assert.equal(line.tool, 'vitest')
  assert.equal(line.passed, line.total)
  assert.equal(Object.hasOwn(line, 'failures'), false)
})

// S22: the token arm of a loop is out of scope; the rail shows no figure of any kind.
Then('no token figure is shown', function (this: LoopWorld): void {
  assert.ok(!this.texts.some((text) => /token/i.test(text)), JSON.stringify(this.texts))
})

Then('the plan rail shows no {string} mark', function (this: LoopWorld, mark: string): void {
  // F4 of the S22 barrier: the runs are filed under the steps of the plan, so the absence of the
  // mark cannot pass because no fact reached the rail.
  const recorded = readFileSync(join(this.root, '.agent-flow', 'verified-facts.jsonl'), 'utf8')
  for (const id of (this.steps ?? []).map((step) => String(step.id))) {
    assert.ok(recorded.includes(`"step":"${id}"`), `no run was filed under ${id}: ${recorded}`)
  }
  assert.ok(!this.texts.includes(mark), JSON.stringify(this.texts))
})
