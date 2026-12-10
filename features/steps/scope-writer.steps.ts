import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createRuleGuardPlugin } from '@agent-flow/capture-opencode/rule-guard'
import { repo } from './rule-shims'

// #221 scope-writer: the operator's agent-flow-plan binds the issue in host state, a fake `gh` on PATH serves
// the issue body and answers only the fixed arguments, and the writer runs as its launcher.
// #223 (S6, S7): a session of an implementing agent asks its host to run the writer; the host's guard (the
// registered Claude Code hook, the OpenCode rule guard) decides, and the writer runs only when it allows.
type ScopeWriterWorld = {
  scopeRoot: string
  worktree: string
  home: string
  bin: string
  scopeReply: string
  runtime: 'Claude Code' | 'OpenCode'
  agentType: string
  executeBefore: (event: unknown) => unknown
  refusal: string | undefined
  scopeBefore: string
  hostStateBefore: string
}

const reason = 'agent-flow: agent-flow-scope refused: the host observes no pm role and no main session'
const seededScope = `${JSON.stringify({ paths: ['seeded/**'] })}\n`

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

const bindWorktree = (world: ScopeWriterWorld, issue: number, first: string, second: string): void => {
  world.scopeRoot = realpathSync(mkdtempSync(join(tmpdir(), 'scope-writer-')))
  world.worktree = join(world.scopeRoot, 'worktree')
  world.home = join(world.scopeRoot, 'home')
  world.bin = join(world.scopeRoot, 'bin')
  for (const folder of [world.worktree, world.home, world.bin]) mkdirSync(folder)
  const plan = spawnSync(process.execPath, [launcherOf('agent-flow-plan'), world.worktree, String(issue), 'Scope'], {
    encoding: 'utf8',
    env: envOf(world),
  })
  assert.equal(plan.status, 0, plan.stderr)
  fakeGh(world, issue, `## Goal\nWrite the scope.\n\n## Touches\n- ${first}\n- ${second}\n\n## Blocked by\nnone\n`)
}

const scopePathOf = (world: ScopeWriterWorld): string => join(world.worktree, '.agent-flow', 'scope.json')

// Everything the host keeps under the sandbox home (the binding, any scope run), paths and bytes.
const hostStateOf = (world: ScopeWriterWorld): string =>
  JSON.stringify(
    readdirSync(world.home, { recursive: true, encoding: 'utf8' })
      .sort()
      .map((path) => {
        const full = join(world.home, path)
        return [path, statSync(full).isFile() ? readFileSync(full, 'utf8') : 'folder']
      }),
  )

const runWriter = (world: ScopeWriterWorld): void => {
  const run = spawnSync(process.execPath, [launcherOf('agent-flow-scope'), world.worktree], {
    encoding: 'utf8',
    env: envOf(world),
  })
  assert.equal(run.error, undefined)
  world.scopeReply = run.status === 0 ? run.stdout.trim() : `exit ${run.status}: ${run.stderr}`
}

// A session of an implementing agent in a worktree the writer would rewrite: bound, a valid Touches, and a
// scope.json that differs from what the writer would write.
const sessionOf = (world: ScopeWriterWorld, runtime: ScopeWriterWorld['runtime'], agentType: string): void => {
  bindWorktree(world, 42, '`core/src/drift/**`', '`features/phase-5/drift-approval.feature`')
  mkdirSync(join(world.worktree, '.agent-flow'), { recursive: true })
  writeFileSync(scopePathOf(world), seededScope)
  world.runtime = runtime
  world.agentType = agentType
  world.scopeBefore = readFileSync(scopePathOf(world), 'utf8')
  world.hostStateBefore = hostStateOf(world)
}

const registeredPreToolUseHook = (): string => {
  const settings = JSON.parse(readFileSync(join(repo, 'capture/claude-code/settings.json'), 'utf8')) as {
    hooks: Record<string, { matcher: string; hooks: { command: string }[] }[]>
  }
  const commands = (settings.hooks.PreToolUse ?? [])
    .filter((entry) => entry.matcher === 'Bash')
    .flatMap((entry) => entry.hooks.map((hook) => hook.command))
  assert.equal(commands.length, 1, 'one hook is registered on Bash for PreToolUse')
  return commands[0] as string
}

const askClaudeCode = (world: ScopeWriterWorld, command: string): string | undefined => {
  const payload = {
    hook_event_name: 'PreToolUse',
    cwd: world.worktree,
    agent_id: 'a1',
    agent_type: world.agentType,
    tool_name: 'Bash',
    tool_input: { command, description: 'Write the scope' },
    tool_use_id: 'toolu_scope',
  }
  const hook = spawnSync('sh', ['-c', registeredPreToolUseHook()], {
    cwd: world.worktree,
    input: JSON.stringify(payload),
    timeout: 10_000,
    encoding: 'utf8',
    env: { ...envOf(world), AGENT_FLOW_HOME: repo, CLAUDE_PROJECT_DIR: world.worktree },
  })
  return hook.status === 0 ? undefined : `exit ${hook.status}: ${hook.stderr}`
}

const askOpenCode = async (world: ScopeWriterWorld, command: string): Promise<string | undefined> => {
  try {
    await world.executeBefore({ tool: 'bash', sessionID: 'ses_child', input: { command, description: 'Write the scope' } })
    return undefined
  } catch (error) {
    return (error as Error).message
  }
}

After(function (this: Partial<ScopeWriterWorld>): void {
  if (this.scopeRoot !== undefined) rmSync(this.scopeRoot, { recursive: true, force: true })
})

Given(
  'a worktree bound to issue {int} whose body has the "## Touches" entries {string} and {string}',
  function (this: ScopeWriterWorld, issue: number, first: string, second: string): void {
    bindWorktree(this, issue, first, second)
  },
)

Given('a Claude Code session whose agent type the hook sees as {string}', function (this: ScopeWriterWorld, agentType: string): void {
  sessionOf(this, 'Claude Code', agentType)
})

// The guard sees the agent of a subagent session on the bus: a main session, then a child of it with this agent.
Given(
  'an OpenCode session whose agent type the rule guard sees as {string}',
  async function (this: ScopeWriterWorld, agentType: string): Promise<void> {
    sessionOf(this, 'OpenCode', agentType)
    this.executeBefore = () => assert.fail('the rule guard registered no execute.before hook')
    const plugin = createRuleGuardPlugin({
      home: repo,
      checkout: repo,
      resolve: (path) => realpathSync(path),
      report: (text) => assert.fail(`the rule guard reported ${text}`),
      exit: (code) => assert.fail(`the rule guard exited ${code}`),
    })
    const created = (sessionID: string, agent: string, parentID?: string) => ({
      type: 'session.created',
      data: { sessionID, agent, title: 'work', ...(parentID === undefined ? {} : { parentID }) },
    })
    await plugin.setup({
      tool: {
        hook: (name: string, callback: (event: unknown) => unknown) => {
          if (name === 'execute.before') this.executeBefore = callback
        },
      },
      event: {
        subscribe: async function* () {
          yield created('ses_main', 'build')
          yield created('ses_child', agentType, 'ses_main')
          // The host's stream stays open while it runs; an ended stream refuses every run on its own.
          await new Promise(() => {})
        },
      },
    })
    await new Promise((resolve) => setImmediate(resolve))
  },
)

When('the pm role runs agent-flow-scope on the worktree', function (this: ScopeWriterWorld): void {
  runWriter(this)
})

// The host runs the command only when its guard allows it; the command is the writer's launcher.
When('that session runs agent-flow-scope', async function (this: ScopeWriterWorld): Promise<void> {
  const command = `node ${launcherOf('agent-flow-scope')} ${this.worktree}`
  this.refusal = this.runtime === 'Claude Code' ? askClaudeCode(this, command) : await askOpenCode(this, command)
  if (this.refusal === undefined) runWriter(this)
})

Then(
  'the hook refuses the call because the host observes no pm role and no main session',
  function (this: ScopeWriterWorld): void {
    assert.equal(this.refusal, `exit 2: ${reason}\n`)
  },
)

Then(
  'the rule guard refuses the call because the host observes no pm role and no main session',
  function (this: ScopeWriterWorld): void {
    assert.equal(this.refusal, reason)
  },
)

Then('no scope run is recorded', function (this: ScopeWriterWorld): void {
  assert.equal(hostStateOf(this), this.hostStateBefore)
})

Then('.agent-flow\\/scope.json is unchanged', function (this: ScopeWriterWorld): void {
  assert.equal(readFileSync(scopePathOf(this), 'utf8'), this.scopeBefore)
})

Then(
  '.agent-flow\\/scope.json holds the entries {string} and {string}',
  function (this: ScopeWriterWorld, first: string, second: string): void {
    const scopePath = scopePathOf(this)
    assert.ok(existsSync(scopePath), `no scope.json; the writer replied ${this.scopeReply}`)
    assert.deepEqual(JSON.parse(readFileSync(scopePath, 'utf8')).paths, [first, second])
  },
)
