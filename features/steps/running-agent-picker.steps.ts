import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Given, Then, When } from '@cucumber/cucumber'
import { createSelectAgent } from '@agent-flow/daemon/agent-selection'
import type { ActiveIssueDescriptor, ActiveIssueSource } from '@agent-flow/daemon/active-issues'
import type { AgentSource } from '@agent-flow/daemon/snapshot'
import { getRunningAgentsRpc, selectAgentRpc } from '../../panel/shared/agent-selection-rpc'
import { getSnapshotRpc } from '../../panel/shared/snapshot-rpc'
import { openedPanel } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

type RunningAgentPickerWorld = PanelWorld & { chosen?: string }

const currentWorkspaceId = 'w1'
const currentProjectId = 'project-current'
const otherProjectId = 'project-other'

const snapshotFor = (workspaceId: string) => ({
  issue: null,
  title: `Worktree ${workspaceId} detail`,
  steps: [],
  currentStepId: null,
  currentAgent: null,
  ci: null,
  unattachedFacts: [],
  omittedUnattachedFacts: 0,
  queue: [],
  omittedRequests: 0,
  requestsUnreadable: false,
  errors: [],
})

const targetOf = (context: string): string => {
  const match = /"([^"]+)"/.exec(context)
  assert.ok(match, context)
  return match[1] ?? ''
}

const projectOf = (context: string): string =>
  context.includes("another project's") ? otherProjectId : currentProjectId

const agentStatusOf = (context: string): string => {
  if (context.includes('an initializing host agent')) return 'initializing'
  if (context.includes('an idle host agent')) return 'idle'
  if (context.includes('a closed host agent')) return 'closed'
  return 'running'
}

const setUpPicker = (world: RunningAgentPickerWorld, context: string): void => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'running-agent-picker-')))
  world.root = root
  const current = join(root, 'current')
  mkdirSync(join(current, '.agent-flow'), { recursive: true })
  const descriptors: ActiveIssueDescriptor[] = [
    {
      id: currentWorkspaceId,
      projectId: currentProjectId,
      status: 'running',
      project: { checkout: { worktreeRoot: current } },
    },
  ]
  const targetId = targetOf(context)
  const hasTarget = !context.startsWith('no worktree named')
  let targetRoot: string | null = null
  if (hasTarget) {
    targetRoot = join(root, targetId)
    mkdirSync(join(targetRoot, '.agent-flow'), { recursive: true })
    descriptors.push({
      id: targetId,
      projectId: projectOf(context),
      status: 'running',
      project: { checkout: { worktreeRoot: targetRoot } },
    })
  }
  const workspaces: ActiveIssueSource = {
    ref: (workspaceId) => ({
      refresh: async () => descriptors.find(({ id }) => id === workspaceId) ?? null,
    }),
    list: async () => ({ entries: descriptors }),
  }
  const status = agentStatusOf(context)
  const agents: AgentSource = {
    list: async () => ({
      entries:
        targetRoot === null
          ? []
          : [{ agent: { status }, project: { checkout: { worktreeRoot: targetRoot } } }],
    }),
  }
  const choice = { workspaceId: targetId, label: `Running agent · ${targetId}`, state: 'running' as const }
  const selectAgent = createSelectAgent({ io: fs })
  world.daemon = {
    [getRunningAgentsRpc.name]: async () => ({ kind: 'running-agents', choices: [choice] }),
    [selectAgentRpc.name]: async (input) => selectAgent(input, workspaces, agents),
  }
}

Given(
  /^(a current-project plan-less worktree "[^"]+" with (?:a|an) (?:running|initializing|idle|closed) host agent|a running host agent in another project's plan-less worktree "[^"]+"|no worktree named "[^"]+") and no agent is selected$/,
  function (this: RunningAgentPickerWorld, context: string): void {
    setUpPicker(this, context)
  },
)

Given(
  '{string} is selected on a plan-less worktree',
  async function (this: RunningAgentPickerWorld, label: string): Promise<void> {
    const workspaceId = label.replace(/^Running agent · /, '')
    setUpPicker(this, `a current-project plan-less worktree "${workspaceId}" with a running host agent`)
    this.chosen = label
    this.daemon = {
      ...this.daemon,
      [getSnapshotRpc.name]: async (input) => {
        const { workspaceId: requestedId } = input as { workspaceId: string }
        return { kind: 'snapshot', snapshot: snapshotFor(requestedId) }
      },
    }
    const panel = await openedPanel(this)
    await panel.press(label)
    this.texts = panel.texts()
  },
)

When(
  'the operator chooses {string} as the agent selection',
  async function (this: RunningAgentPickerWorld, choice: string): Promise<void> {
    this.chosen = choice
    const panel = await openedPanel(this)
    await panel.press(choice)
    this.texts = panel.texts()
  },
)

When(
  'the operator selects that row',
  async function (this: RunningAgentPickerWorld): Promise<void> {
    assert.ok(this.chosen !== undefined)
    const panel = await openedPanel(this)
    await panel.press(this.chosen)
    this.texts = panel.texts()
  },
)

Then(
  'the panel shows {string} as selected with state {string}',
  function (this: RunningAgentPickerWorld, label: string, state: string): void {
    const selectedAt = this.texts.indexOf('Selected agent')
    assert.ok(selectedAt >= 0, JSON.stringify(this.texts))
    assert.deepEqual(this.texts.slice(selectedAt + 1, selectedAt + 3), [label, state])
  },
)

Then(
  'the panel refuses the choice without changing the current selection',
  function (this: RunningAgentPickerWorld): void {
    assert.ok(this.chosen !== undefined && this.texts.includes(this.chosen), JSON.stringify(this.texts))
    assert.equal(this.texts.includes('Selected agent'), false, JSON.stringify(this.texts))
    assert.equal(this.texts.includes('running'), false, JSON.stringify(this.texts))
  },
)

Then(
  'the panel opens worktree {string} detail',
  function (this: RunningAgentPickerWorld, workspaceId: string): void {
    assert.ok(this.texts.includes(`Worktree ${workspaceId} detail`), JSON.stringify(this.texts))
    assert.equal(this.texts.includes(`Worktree ${currentWorkspaceId} detail`), false, JSON.stringify(this.texts))
  },
)
