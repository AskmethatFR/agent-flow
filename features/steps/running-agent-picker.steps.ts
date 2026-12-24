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

const setUpPicker = (
  world: RunningAgentPickerWorld,
  context: string,
  additionalWorkspaceIds: readonly string[] = [],
): void => {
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
  const targetIds = [targetId, ...additionalWorkspaceIds]
  const targetRoots = new Map<string, string>()
  if (hasTarget) {
    for (const id of targetIds) {
      const targetRoot = join(root, id)
      mkdirSync(join(targetRoot, '.agent-flow'), { recursive: true })
      descriptors.push({
        id,
        name: `Running agent · ${id}`,
        projectId: projectOf(context),
        status: 'running',
        project: { checkout: { worktreeRoot: targetRoot } },
      })
      targetRoots.set(id, targetRoot)
    }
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
      entries: [...targetRoots.values()].map((targetRoot) => ({
        agent: { status },
        project: { checkout: { worktreeRoot: targetRoot } },
      })),
    }),
  }
  const choices = targetIds.map((workspaceId) => ({
    workspaceId,
    label: `Running agent · ${workspaceId}`,
    state: 'running' as const,
  }))
  const selectAgent = createSelectAgent({ io: fs })
  world.daemon = {
    [getRunningAgentsRpc.name]: async () => ({ kind: 'running-agents', choices }),
    [selectAgentRpc.name]: async (input) => selectAgent(input, workspaces, agents),
  }
}

const selectRunningAgent = async (
  world: RunningAgentPickerWorld,
  label: string,
  additionalWorkspaceIds: readonly string[] = [],
): Promise<void> => {
  const workspaceId = label.replace(/^Running agent · /, '')
  setUpPicker(
    world,
    `a current-project plan-less worktree "${workspaceId}" with a running host agent`,
    additionalWorkspaceIds,
  )
  world.chosen = label
  world.daemon = {
    ...world.daemon,
    [getSnapshotRpc.name]: async (input) => {
      const { workspaceId: requestedId } = input as { workspaceId: string }
      return { kind: 'snapshot', snapshot: snapshotFor(requestedId) }
    },
  }
  const panel = await openedPanel(world)
  await panel.press(label)
  world.texts = panel.texts()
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
    await selectRunningAgent(this, label)
  },
)

Given(
  '{string} is selected',
  async function (this: RunningAgentPickerWorld, label: string): Promise<void> {
    const workspaceId = label.replace(/^Running agent · /, '')
    await selectRunningAgent(
      this,
      label,
      ['w7', 'w8'].filter((id) => id !== workspaceId),
    )
  },
)

Given(
  '{string} is selected and its worktree detail is open',
  async function (this: RunningAgentPickerWorld, label: string): Promise<void> {
    await selectRunningAgent(this, label)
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

When(
  'the operator chooses {string} from the agent picker',
  async function (this: RunningAgentPickerWorld, choice: string): Promise<void> {
    const panel = await openedPanel(this)
    await panel.press(choice)
    this.texts = panel.texts()
  },
)

When(
  'the operator clears the agent selection',
  async function (this: RunningAgentPickerWorld): Promise<void> {
    const panel = await openedPanel(this)
    await panel.press('Clear selection')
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

Then(
  '{string} is the only selected agent',
  function (this: RunningAgentPickerWorld, label: string): void {
    const selectedAt = this.texts.indexOf('Selected agent')
    assert.ok(selectedAt >= 0, JSON.stringify(this.texts))
    assert.deepEqual(this.texts.slice(selectedAt + 1, selectedAt + 3), [label, 'running'])
    assert.equal(this.texts.filter((text) => text === 'Selected agent').length, 1, JSON.stringify(this.texts))
  },
)

Then(
  'the panel shows no selected agent or open worktree detail',
  function (this: RunningAgentPickerWorld): void {
    const selectedWorkspaceId = (this.chosen ?? '').replace(/^Running agent · /, '')
    assert.equal(this.texts.includes('Selected agent'), false, JSON.stringify(this.texts))
    assert.equal(
      this.texts.includes(`Worktree ${selectedWorkspaceId} detail`),
      false,
      JSON.stringify(this.texts),
    )
    assert.ok(this.texts.includes(`Worktree ${currentWorkspaceId} detail`), JSON.stringify(this.texts))
  },
)
