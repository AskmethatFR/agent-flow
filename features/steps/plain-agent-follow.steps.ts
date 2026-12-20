import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { After, Given, Then, When } from '@cucumber/cucumber'
import { createGetSnapshot } from '../../daemon/src/snapshot/get-snapshot'
import type { TimelineEntry, WorkspaceSource } from '../../daemon/src/snapshot/get-snapshot'
import { createObservationStore } from '../../daemon/src/snapshot/observation-store'

export type PlainAgentFollowRun = {
  readonly root: string
  readonly launchBefore: string
  readonly end: () => Promise<void>
  readonly gitStatus: () => string
  readonly instructionCalls: () => readonly string[]
  readonly launchConfiguration: () => string
}

type PlainAgentFollowWorld = { run?: PlainAgentFollowRun }

const READ_CALLS = new Set([
  'agents.list',
  'agents.ref',
  'agent.refresh',
  'timeline.refetch',
  'workspaces.ref',
  'workspaces.refresh',
])

const git = (cwd: string, args: readonly string[]): string => {
  const result = spawnSync('git', [...args], { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

const observedEntries = (status: string): TimelineEntry[] => [
  {
    item: {
      type: 'tool_call',
      callId: 'call-dev-lane',
      name: 'Agent',
      status,
      error: null,
      detail: {
        type: 'sub_agent',
        subAgentType: 'agentic-team:dev-mid',
        description: 'Dev lane T6 #332',
        log: '',
        actions: [],
      },
    },
  },
  {
    item: {
      type: 'tool_call',
      callId: 'question-1',
      name: 'AskUserQuestion',
      status,
      error: null,
      detail: { type: 'plain_text', label: 'Question', text: 'Which table?\norders' },
    },
  },
]

export const startPlainAgentRun = async (): Promise<PlainAgentFollowRun> => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'plain-agent-follow-')))
  const worktree = join(root, 'worktree')
  const home = join(root, 'home')
  const launchPath = join(root, 'launch-config.json')
  mkdirSync(worktree)
  mkdirSync(home)
  git(worktree, ['init', '--quiet'])
  git(worktree, ['config', 'user.email', 'plain@example.test'])
  git(worktree, ['config', 'user.name', 'Plain Agent'])
  writeFileSync(join(worktree, 'tracked.txt'), 'plain agent\n')
  git(worktree, ['add', 'tracked.txt'])
  git(worktree, ['commit', '--quiet', '-m', 'Plain agent baseline'])

  const launchBefore = `${JSON.stringify(
    { rules: ['plain-rule'], hooks: ['plain-hook'], instructions: ['plain-instruction'] },
    null,
    2,
  )}\n`
  writeFileSync(launchPath, launchBefore)

  let current = new Date('2026-12-20T10:00:00.000Z')
  let status = 'running'
  let timeline = observedEntries('running')
  const calls: string[] = []
  const now = () => current
  const workspaces: WorkspaceSource = {
    ref: () => {
      calls.push('workspaces.ref')
      return {
        refresh: async () => {
          calls.push('workspaces.refresh')
          return { project: { checkout: { worktreeRoot: worktree } } }
        },
      }
    },
  }
  const agents = {
    list: async () => {
      calls.push('agents.list')
      return {
        entries: [{ agent: { id: 'a1', status }, project: { checkout: { worktreeRoot: worktree } } }],
      }
    },
    create: async () => {
      calls.push('agents.create')
    },
    ref: () => {
      calls.push('agents.ref')
      return {
        refresh: async () => {
          calls.push('agent.refresh')
          return null
        },
        send: async () => {
          calls.push('agent.send')
        },
        run: async () => {
          calls.push('agent.run')
        },
        respondToPermission: async () => {
          calls.push('agent.respondToPermission')
        },
        archive: async () => {
          calls.push('agent.archive')
        },
        detach: async () => {
          calls.push('agent.detach')
        },
        timeline: {
          refetch: async () => {
            calls.push('timeline.refetch')
            return { entries: timeline }
          },
          append: async () => {
            calls.push('timeline.append')
          },
        },
      }
    },
  }
  const observations = createObservationStore({ now })
  const getSnapshot = createGetSnapshot({
    io: fs,
    now,
    ciStatus: async () => ({ noPullRequest: true }),
    home,
    env: {},
  })
  const poll = () => getSnapshot({ workspaceId: 'w1' }, workspaces, observations.observing(agents))

  observations.recordPermissionEvent({
    type: 'requested',
    agentId: 'a1',
    workspaceId: 'w1',
    request: { id: 'permission-1', name: 'Bash', kind: 'tool' },
  })
  const first = await poll()
  assert.equal(first.kind, 'snapshot')
  if (first.kind !== 'snapshot') throw new Error('expected the plain agent snapshot')
  assert.equal(first.snapshot.steps.length, 1)

  const end = async (): Promise<void> => {
    status = 'closed'
    timeline = observedEntries('completed')
    current = new Date('2026-12-20T10:02:00.000Z')
    observations.recordPermissionEvent({
      type: 'resolved',
      agentId: 'a1',
      workspaceId: 'w1',
      requestId: 'permission-1',
      resolution: { behavior: 'allow' },
    })
    const reply = await poll()
    assert.equal(reply.kind, 'snapshot')
    if (reply.kind !== 'snapshot') return
    assert.equal(reply.snapshot.steps.length, 1)
    const facts = [...reply.snapshot.steps.flatMap((step) => step.facts), ...reply.snapshot.unattachedFacts]
    assert.deepEqual(
      facts.map((fact) => fact.source).sort(),
      ['AskUserQuestion', 'agent.permission_resolved'],
    )
  }

  return {
    root,
    launchBefore,
    end,
    gitStatus: () => git(worktree, ['status', '--porcelain']),
    instructionCalls: () => calls.filter((call) => !READ_CALLS.has(call)),
    launchConfiguration: () => readFileSync(launchPath, 'utf8'),
  }
}

const runOf = (world: PlainAgentFollowWorld): PlainAgentFollowRun => {
  assert.ok(world.run)
  return world.run
}

Given('a plain agent run that launched a sub-agent, asked a question and requested a permission', async function (
  this: PlainAgentFollowWorld,
): Promise<void> {
  this.run = await startPlainAgentRun()
})

When('the run ends', async function (this: PlainAgentFollowWorld): Promise<void> {
  await runOf(this).end()
})

Then(
  "git status of the worktree shows no file created or changed by Agent Flow and the agent's launch configuration holds no Agent Flow rule, hook or instruction",
  function (this: PlainAgentFollowWorld): void {
    const run = runOf(this)
    assert.equal(run.gitStatus(), '')
    assert.deepEqual(run.instructionCalls(), [])
    assert.equal(run.launchConfiguration(), run.launchBefore)
    assert.doesNotMatch(run.launchConfiguration(), /agent-flow/i)
  },
)

After(function (this: PlainAgentFollowWorld): void {
  if (this.run !== undefined) rmSync(this.run.root, { recursive: true, force: true })
})
