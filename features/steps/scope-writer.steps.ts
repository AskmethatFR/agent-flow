import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'

// #221 scope-writer: the operator's agent-flow-plan binds the issue in host state, a fake `gh` on PATH serves
// the issue body and answers only the fixed arguments, and the writer runs as its launcher.
type ScopeWriterWorld = {
  scopeRoot: string
  worktree: string
  home: string
  bin: string
  scopeReply: string
  scopeRun: { status: number | null; stderr: string }
}

const launcherOf = (name: string): string =>
  fileURLToPath(new URL(`../../capture/shared/bin/${name}.mjs`, import.meta.url))

const envOf = (world: ScopeWriterWorld): NodeJS.ProcessEnv => ({
  ...process.env,
  HOME: world.home,
  PATH: `${world.bin}${delimiter}${process.env.PATH ?? ''}`,
})

const ghCalls = (world: ScopeWriterWorld): string => join(world.scopeRoot, 'gh-calls')

// The double logs every call before it checks the arguments, so "no gh call" holds whatever was asked.
const fakeGh = (world: ScopeWriterWorld, issue: number, body: string): void => {
  const response = join(world.scopeRoot, 'issue.json')
  writeFileSync(response, JSON.stringify({ body }))
  const gh = join(world.bin, 'gh')
  writeFileSync(
    gh,
    `#!/bin/sh\necho "$*" >> '${ghCalls(world)}'\n[ "$*" = "issue view ${issue} --json body" ] || exit 64\ncat '${response}'\n`,
  )
  chmodSync(gh, 0o755)
}

const sandbox = (world: ScopeWriterWorld): void => {
  world.scopeRoot = realpathSync(mkdtempSync(join(tmpdir(), 'scope-writer-')))
  world.worktree = join(world.scopeRoot, 'worktree')
  world.home = join(world.scopeRoot, 'home')
  world.bin = join(world.scopeRoot, 'bin')
  for (const folder of [world.worktree, world.home, world.bin]) mkdirSync(folder)
}

// The operator's agent-flow-plan writes the binding, then gh serves the body.
const boundWorktree = (world: ScopeWriterWorld, issue: number, body: string): void => {
  sandbox(world)
  const plan = spawnSync(process.execPath, [launcherOf('agent-flow-plan'), world.worktree, String(issue), 'Scope'], {
    encoding: 'utf8',
    env: envOf(world),
  })
  assert.equal(plan.status, 0, plan.stderr)
  fakeGh(world, issue, body)
}

const scopeFile = (world: ScopeWriterWorld): string => join(world.worktree, '.agent-flow', 'scope.json')

const entryRefusal = (message: string) => ({ file: 'scope.json', location: 'paths[0]', field: 'paths', message })
const issueRefusal = (message: string) => ({ file: 'issue', location: null, field: null, message })

// Each reason the feature names, as the one error the writer prints.
const refusals: Record<string, object> = {
  'absolute path': entryRefusal('must be relative to the repository root'),
  'parent segment': entryRefusal('must not contain an empty, . or .. segment'),
  'empty entry': entryRefusal('length must be at least 1'),
  'catch-all pattern': entryRefusal('must name at least one literal character'),
  'entry is not a backticked path': issueRefusal('has a Touches entry that is not a backticked path'),
  'no Touches section': issueRefusal('has no Touches section'),
  'no issue binding': { file: 'issue-binding', location: null, field: null, message: 'is missing' },
}

After(function (this: Partial<ScopeWriterWorld>): void {
  if (this.scopeRoot !== undefined) rmSync(this.scopeRoot, { recursive: true, force: true })
})

Given(
  'a worktree bound to issue {int} whose body has the "## Touches" entries {string} and {string}',
  function (this: ScopeWriterWorld, issue: number, first: string, second: string): void {
    boundWorktree(this, issue, `## Goal\nWrite the scope.\n\n## Touches\n- ${first}\n- ${second}\n\n## Blocked by\nnone\n`)
  },
)

Given(
  'a worktree bound to issue {int} whose "## Touches" section holds the entry {string}',
  function (this: ScopeWriterWorld, issue: number, entry: string): void {
    boundWorktree(this, issue, `## Goal\nWrite the scope.\n\n## Touches\n- ${entry}\n\n## Blocked by\nnone\n`)
  },
)

Given(
  'a worktree bound to issue {int} whose body has no "## Touches" section',
  function (this: ScopeWriterWorld, issue: number): void {
    boundWorktree(this, issue, '## Goal\nWrite the scope.\n\n## Expected scope paths\n- `a.ts`\n')
  },
)

// No agent-flow-plan run: .agent-flow exists, host state holds no binding, gh would serve issue 42.
Given('a worktree with no issue binding in host state', function (this: ScopeWriterWorld): void {
  sandbox(this)
  mkdirSync(join(this.worktree, '.agent-flow'))
  fakeGh(this, 42, '## Touches\n- `a.ts`\n')
})

Given('.agent-flow\\/scope.json does not exist', function (this: ScopeWriterWorld): void {
  assert.equal(existsSync(scopeFile(this)), false)
})

When('the pm role runs agent-flow-scope on the worktree', function (this: ScopeWriterWorld): void {
  const run = spawnSync(process.execPath, [launcherOf('agent-flow-scope'), this.worktree], {
    encoding: 'utf8',
    env: envOf(this),
  })
  assert.equal(run.error, undefined)
  this.scopeRun = { status: run.status, stderr: run.stderr }
  this.scopeReply = run.status === 0 ? run.stdout.trim() : `exit ${run.status}: ${run.stderr}`
})

// What agent-flow-scope printed, or its exit status and stderr when it refused.
Then('the writer replies {string}', function (this: ScopeWriterWorld, reply: string): void {
  assert.equal(this.scopeReply, reply)
})

Then(
  '.agent-flow\\/scope.json holds the entries {string} and {string}',
  function (this: ScopeWriterWorld, first: string, second: string): void {
    const scopePath = scopeFile(this)
    assert.ok(existsSync(scopePath), `no scope.json; the writer replied ${this.scopeReply}`)
    assert.deepEqual(JSON.parse(readFileSync(scopePath, 'utf8')).paths, [first, second])
  },
)

// The outline substitutes the reason bare, the single scenarios quote it.
Then(/^the writer refuses with the reason "?([^"]+)"?$/, function (this: ScopeWriterWorld, reason: string): void {
  const expected = refusals[reason]
  assert.ok(expected !== undefined, `no refusal is mapped for the reason ${reason}`)
  assert.equal(this.scopeRun.status, 1, `the writer replied ${this.scopeReply}`)
  assert.deepEqual(JSON.parse(this.scopeRun.stderr), { errors: [expected] })
})

Then('no gh call is made', function (this: ScopeWriterWorld): void {
  assert.equal(existsSync(ghCalls(this)), false)
})
