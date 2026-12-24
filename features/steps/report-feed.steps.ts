import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, linkSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Given, Then, When } from '@cucumber/cucumber'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import type { Snapshot } from '@agent-flow/core/snapshot'
import { createGetSnapshot } from '@agent-flow/daemon/snapshot'
import type { AgentSource, WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { passingCiOf } from './passing-ci'

type ReportFeedWorld = {
  root: string
  worktree: string
  snapshot: Snapshot
}

// The home of the capture hook and of the snapshot: a folder of the scenario's root, never the real
// home, as in fact-capture.steps.ts.
const homeOf = (world: ReportFeedWorld): string => join(world.root, 'home')

// The host record holds a copy of each line the hook wrote (verified-facts.md S17).
const recordPathOf = (world: ReportFeedWorld): string =>
  join(
    homeOf(world),
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(realpathSync(world.worktree)).digest('hex'),
    'verified-facts.jsonl',
  )

// A Given line stands for a line the hook wrote: it goes to the worktree file and to the record.
const writeCapturedLines = (world: ReportFeedWorld, text: string): void => {
  writeFileSync(factFileOf(world), text)
  mkdirSync(join(recordPathOf(world), '..'), { recursive: true })
  writeFileSync(recordPathOf(world), text)
}

const noAgents: AgentSource = { list: async () => ({ entries: [] }) }

const workspaceOf = (worktreeRoot: string): WorkspaceSource => ({
  ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot } } }) }),
})

const validLine = (step = 's1', passed = 1, total = 1): string =>
  `${JSON.stringify({
    at: '2026-11-23T12:00:00.000Z',
    tool: 'vitest',
    step,
    attachment: 'role',
    role: 'dev-a',
    roleFrom: 'agent',
    passed,
    total,
    failedSuites: 0,
  })}\n`

const factFileOf = (world: ReportFeedWorld): string => join(world.worktree, '.agent-flow', 'verified-facts.jsonl')

Given(
  'the verified-fact file of that worktree has a vitest line of {int} passed out of {int} on step {string}',
  function (this: ReportFeedWorld, passed: number, total: number, step: string): void {
    writeCapturedLines(this, validLine(step, passed, total))
  },
)

const repo = fileURLToPath(new URL('../../', import.meta.url))

// The real fact hook, spawned as fact-capture.steps.ts does: the host sends PreToolUse, then the
// PostToolUse of a run that wrote its report just before it ended.
const spawnFactHook = (world: ReportFeedWorld, event: object): void => {
  mkdirSync(homeOf(world), { recursive: true })
  const result = spawnSync(join(repo, 'node_modules/.bin/tsx'), [join(repo, 'capture/claude-code/src/fact-capture/hook.ts')], {
    cwd: world.worktree,
    input: JSON.stringify(event),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: world.worktree, HOME: homeOf(world) },
  })
  assert.equal(result.status, 0)
}

Given(
  'the fact hook captured a vitest run of {int} passed out of {int} in that worktree',
  function (this: ReportFeedWorld, passed: number, total: number): void {
    const run = {
      cwd: this.worktree,
      tool_name: 'Bash',
      tool_input: { command: 'npx vitest run --reporter=json --outputFile=reports/vitest/vitest.json' },
      tool_use_id: 'toolu_s7',
    }
    spawnFactHook(this, { hook_event_name: 'PreToolUse', ...run })
    mkdirSync(join(this.worktree, 'reports', 'vitest'), { recursive: true })
    writeFileSync(
      join(this.worktree, 'reports', 'vitest', 'vitest.json'),
      JSON.stringify({ numTotalTests: total, numPassedTests: passed, numFailedTests: total - passed, numFailedTestSuites: 0, testResults: [] }),
    )
    const tool_response = { stdout: '', stderr: '', interrupted: false, isImage: false, noOutputExpected: false }
    spawnFactHook(this, { hook_event_name: 'PostToolUse', tool_response, ...run, duration_ms: 60_000 })
  },
)

Given(
  'a vitest line of {int} passed out of {int} on step {string} was appended by hand to the verified-fact file of that worktree',
  function (this: ReportFeedWorld, passed: number, total: number, step: string): void {
    appendFileSync(factFileOf(this), validLine(step, passed, total))
  },
)

Given(
  'an exact copy of the captured line was appended by hand to the verified-fact file of that worktree',
  function (this: ReportFeedWorld): void {
    appendFileSync(factFileOf(this), fs.readFileSync(factFileOf(this), 'utf8'))
  },
)

Given(
  'the verified-fact file of that worktree has an unattached vitest line of {int} passed out of {int}',
  function (this: ReportFeedWorld, passed: number, total: number): void {
    const line = JSON.stringify({
      at: '2026-11-23T12:00:00.000Z',
      tool: 'vitest',
      step: null,
      attachment: 'unattached',
      role: null,
      roleFrom: null,
      passed,
      total,
      failedSuites: 0,
    })
    writeCapturedLines(this, `${line}\n`)
  },
)

const obstacles: Record<string, (world: ReportFeedWorld) => void> = {
  'a directory': (world) => mkdirSync(factFileOf(world)),
  'a FIFO': (world) => execFileSync('mkfifo', [factFileOf(world)]),
  'a hard link': (world) => {
    const original = join(world.worktree, 'original-facts.jsonl')
    writeFileSync(original, validLine())
    linkSync(original, factFileOf(world))
  },
}

Given(
  /^the verified-fact file of that worktree is (a directory|a FIFO|a hard link)$/,
  function (this: ReportFeedWorld, obstacle: string): void {
    obstacles[obstacle]?.(this)
  },
)

Given(
  'the verified-fact file of that worktree is a symlink to a file outside the worktree',
  function (this: ReportFeedWorld): void {
    const outside = join(this.worktree, '..', 'outside-facts.jsonl')
    writeFileSync(outside, validLine())
    symlinkSync(outside, factFileOf(this))
  },
)

Given(
  'the verified-fact file of that worktree is one byte over the bound with at most that many characters',
  function (this: ReportFeedWorld): void {
    const multiByteStep = 'é'.repeat(1000)
    const lineWith = (step: string): string => validLine().replace('"s1"', JSON.stringify(step))
    const missing = MAX_TEXT_LENGTH + 1 - Buffer.byteLength(lineWith(multiByteStep))
    const line = lineWith(multiByteStep + 'a'.repeat(missing))
    assert.equal(Buffer.byteLength(line), MAX_TEXT_LENGTH + 1)
    assert.ok(line.length <= MAX_TEXT_LENGTH)
    writeFileSync(factFileOf(this), line)
  },
)

When(
  'the panel asks for the snapshot of that worktree without agents',
  async function (this: ReportFeedWorld): Promise<void> {
    const getSnapshot = createGetSnapshot({
      io: fs,
      now: () => new Date('2026-11-01T10:00:00.000Z'),
      ciStatus: passingCiOf('678b2c7355d66c094c072c5dcc2cb8ec26d70c68'),
      home: homeOf(this),
    })
    const reply = await getSnapshot({ workspaceId: 'w1' }, workspaceOf(this.worktree), noAgents)
    assert.equal(reply.kind, 'snapshot')
    this.snapshot = reply.snapshot
  },
)

Then(
  'the step {string} of the snapshot carries the verified fact {string} from {string}',
  function (this: ReportFeedWorld, id: string, label: string, source: string): void {
    const step = this.snapshot.steps.find((candidate) => candidate.id === id)
    assert.ok(step !== undefined)
    // Every line here ran after the fixed clock of the snapshot, so its age is "just now" (#381).
    assert.deepEqual(
      step.facts.filter(({ origin }) => origin === 'verified'),
      [{ origin: 'verified', source, label, age: 'just now' }],
    )
  },
)

Then(
  'the snapshot carries the issue-level verified fact {string} from {string}',
  function (this: ReportFeedWorld, label: string, source: string): void {
    assert.deepEqual(this.snapshot.unattachedFacts, [{ origin: 'verified', source, label }])
  },
)

Then('the snapshot carries no verified fact', function (this: ReportFeedWorld): void {
  assert.deepEqual(
    this.snapshot.steps.flatMap(({ facts }) => facts.filter(({ origin }) => origin === 'verified')),
    [],
  )
})

Then(
  'the snapshot has the single error {string} saying {string}',
  function (this: ReportFeedWorld, file: string, message: string): void {
    assert.deepEqual(this.snapshot.errors, [{ file, location: null, field: null, message }])
  },
)

Then(
  'the snapshot has the single error at line {int} of {string} saying {string}',
  function (this: ReportFeedWorld, location: number, file: string, message: string): void {
    assert.deepEqual(this.snapshot.errors, [{ file, location, field: null, message }])
  },
)

Then('the snapshot has no error', function (this: ReportFeedWorld): void {
  assert.deepEqual(this.snapshot.errors, [])
})
