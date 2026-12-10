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
}

const launcherOf = (name: string): string =>
  fileURLToPath(new URL(`../../capture/shared/bin/${name}.mjs`, import.meta.url))

const envOf = (world: ScopeWriterWorld): NodeJS.ProcessEnv => ({
  ...process.env,
  HOME: world.home,
  PATH: `${world.bin}${delimiter}${process.env.PATH ?? ''}`,
})

const fakeGh = (world: ScopeWriterWorld, issue: number, body: string): void => {
  const response = join(world.scopeRoot, 'issue.json')
  writeFileSync(response, JSON.stringify({ body }))
  const gh = join(world.bin, 'gh')
  writeFileSync(gh, `#!/bin/sh\n[ "$*" = "issue view ${issue} --json body" ] || exit 64\ncat '${response}'\n`)
  chmodSync(gh, 0o755)
}

After(function (this: Partial<ScopeWriterWorld>): void {
  if (this.scopeRoot !== undefined) rmSync(this.scopeRoot, { recursive: true, force: true })
})

Given(
  'a worktree bound to issue {int} whose body has the "## Touches" entries {string} and {string}',
  function (this: ScopeWriterWorld, issue: number, first: string, second: string): void {
    this.scopeRoot = realpathSync(mkdtempSync(join(tmpdir(), 'scope-writer-')))
    this.worktree = join(this.scopeRoot, 'worktree')
    this.home = join(this.scopeRoot, 'home')
    this.bin = join(this.scopeRoot, 'bin')
    for (const folder of [this.worktree, this.home, this.bin]) mkdirSync(folder)
    const plan = spawnSync(process.execPath, [launcherOf('agent-flow-plan'), this.worktree, String(issue), 'Scope'], {
      encoding: 'utf8',
      env: envOf(this),
    })
    assert.equal(plan.status, 0, plan.stderr)
    fakeGh(this, issue, `## Goal\nWrite the scope.\n\n## Touches\n- ${first}\n- ${second}\n\n## Blocked by\nnone\n`)
  },
)

When('the pm role runs agent-flow-scope on the worktree', function (this: ScopeWriterWorld): void {
  const run = spawnSync(process.execPath, [launcherOf('agent-flow-scope'), this.worktree], {
    encoding: 'utf8',
    env: envOf(this),
  })
  assert.equal(run.error, undefined)
  this.scopeReply = run.status === 0 ? run.stdout.trim() : `exit ${run.status}: ${run.stderr}`
})

Then(
  '.agent-flow\\/scope.json holds the entries {string} and {string}',
  function (this: ScopeWriterWorld, first: string, second: string): void {
    const scopePath = join(this.worktree, '.agent-flow', 'scope.json')
    assert.ok(existsSync(scopePath), `no scope.json; the writer replied ${this.scopeReply}`)
    assert.deepEqual(JSON.parse(readFileSync(scopePath, 'utf8')).paths, [first, second])
  },
)
