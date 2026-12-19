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
import { openedPanel } from '../support/panel-host.ts'
import type { PanelWorld } from '../support/panel-host.ts'

type RunningAgentPickerWorld = PanelWorld & { chosen?: string }

const currentWorkspaceId = 'w1'
const currentProjectId = 'project-current'
const otherProjectId = 'project-other'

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

Given(
  /^(a current-project plan-less worktree "[^"]+" with (?:a|an) (?:running|initializing|idle|closed) host agent|a running host agent in another project's plan-less worktree "[^"]+"|no worktree named "[^"]+") and no agent is selected$/,
  function (this: RunningAgentPickerWorld, context: string): void {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'running-agent-picker-')))
    this.root = root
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
    this.daemon = {
      [getRunningAgentsRpc.name]: async () => ({ kind: 'running-agents', choices: [choice] }),
      [selectAgentRpc.name]: async (input) => selectAgent(input, workspaces, agents),
    }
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
