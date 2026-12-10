import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Given, Then, When } from '@cucumber/cucumber'
import { checkContractFile } from '@agent-flow/core/contracts'
import type { PanelWorld } from '../support/panel-host.ts'

// The plan comes from 'a plan with step {string} in progress' (to-decide-queue.steps.ts): world.root
// is the worktree, removed by the panel-host After hook. The capture runs the real Claude Code hook,
// as fact-capture.steps.ts does.
type LoopWorld = PanelWorld & {
  loopFailure?: { readonly test: string; readonly message: string }
  loopLine?: Record<string, unknown>
  loopLineText?: string
}

const repo = fileURLToPath(new URL('../../', import.meta.url))
const factHook = join(repo, 'capture/claude-code/src/fact-capture/hook.ts')
const command = 'npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json'

// A vitest JSON report as the reporter writes it: the file under testResults[].name as an absolute
// path, each test under assertionResults with its fullName, a failed test with its failureMessages.
const writeVitestReport = (world: LoopWorld, total: number, failed: readonly { title: string; message: string }[], file = 'a.test.ts'): void => {
  const assertion = (title: string, status: string, failureMessages: readonly string[]) => ({
    ancestorTitles: [],
    fullName: title,
    status,
    title,
    failureMessages,
  })
  const passing = Array.from({ length: total - failed.length }, (_, index) => assertion(`passes ${index + 1}`, 'passed', []))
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
    const separator = ' > '
    const at = test.indexOf(separator)
    assert.notEqual(at, -1, `the test id ${test} names no file`)
    this.loopFailure = { test, message }
    writeVitestReport(this, 3, [{ title: test.slice(at + separator.length), message }], test.slice(0, at))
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
// The hook's home lives only for the run: no later step reads the host record.
When('the run is captured', function (this: LoopWorld): void {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'loop-detection-home-')))
  const run = {
    cwd: this.root,
    agent_id: 'a1b2c3',
    tool_name: 'Bash',
    tool_input: { command, description: 'Run vitest' },
    tool_use_id: `toolu_${randomUUID()}`,
  }
  const ended =
    this.loopFailure === undefined
      ? { hook_event_name: 'PostToolUse', tool_response: { stdout: '', stderr: '', interrupted: false } }
      : { hook_event_name: 'PostToolUseFailure', error: 'Exit code 1', is_interrupt: false }
  try {
    spawnEvent(this, home, { hook_event_name: 'PreToolUse', ...run })
    spawnEvent(this, home, { ...ended, ...run, duration_ms: 60_000 })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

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
