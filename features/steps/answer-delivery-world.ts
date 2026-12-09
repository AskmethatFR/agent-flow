import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAnswerRequest } from '@agent-flow/daemon/answer'
import type { AnswerAgents, AnswerReply } from '@agent-flow/daemon/answer'
import type { WorkspaceSource } from '@agent-flow/daemon/snapshot'
import { snapshotOf } from './snapshot-of'

// What the answer steps (#177 answer-delivery, #179 answer-request) share: the world, and the fakes the daemon
// handler is driven through. Not a step file: it registers nothing.
type AgentEntries = Awaited<ReturnType<AnswerAgents['list']>>['entries']

// The host's own read of an agent just before the send, or how that read fails.
export type OwnRead = Record<string, unknown> | 'fails' | 'finds nothing'

// An agent as the host holds it: where it works, when it was last updated, and what its own read returns.
// `own` defaults to an idle agent with an empty permission list.
export type HostAgent = { id: string; worktreeRoot: string; updatedAt: string; own?: OwnRead }

// What the recorder saw of one `agents.ref(id).send(text, options)` call.
export type Send = { agentId: string; text: string; options: unknown; responsesWhenSent: string | null }

export type AnswerDeliveryWorld = {
  root: string
  worktree: string
  responsesBefore: string | null
  workspaces: WorkspaceSource | undefined
  before: Map<string, string>
  hostAgents: HostAgent[]
  sends: Send[]
  answered: { id: string; answer: string }
  rejection: (Error & { code?: string }) | undefined
  neverSettles: boolean
  // The host read the reply would wait on that the host never settles: its agent listing, or its own read of the agent.
  neverSettlesRead: 'listing' | 'own read' | undefined
  listing: Error | undefined
  reply: AnswerReply
  replies: AnswerReply[]
}

export const answeredAt = new Date('2026-12-08T10:00:00.000Z')

export const idleRead = (id: string): Record<string, unknown> => ({ id, status: 'idle', pendingPermissions: [] })

export const workspaceOf = (worktreeRoot: string): WorkspaceSource => ({
  ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot } } }) }),
})

export const responsesPath = (world: AnswerDeliveryWorld): string => join(world.worktree, '.agent-flow', 'responses.jsonl')

// The host orders and pages its agents as the request asks; the daemon never sorts.
// The list names where an agent works: it does not carry what the agent's own read does.
const listedBy = (hostAgents: HostAgent[], options: Parameters<AnswerAgents['list']>[0]): AgentEntries => {
  const sorted = [...hostAgents]
  for (const { key, direction } of [...options.sort].reverse()) {
    assert.equal(key, 'updated_at', `the host sorts on updated_at only, not ${key}`)
    const sign = direction === 'desc' ? -1 : 1
    sorted.sort((a, b) => sign * (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)))
  }
  return sorted.slice(0, options.page.limit).map(({ id, worktreeRoot }) => ({
    agent: { id, status: 'idle' },
    project: { checkout: { worktreeRoot } },
  }))
}

// The host's own read of one agent, as the fake returns it.
const readOf = async (world: AnswerDeliveryWorld, agentId: string): ReturnType<ReturnType<AnswerAgents['ref']>['refresh']> => {
  if (world.neverSettlesRead === 'own read') return new Promise<never>(() => {})
  const own = world.hostAgents.find(({ id }) => id === agentId)?.own ?? idleRead(agentId)
  if (own === 'fails') throw new Error('host read failed: sentinel-read-5b7d')
  return own === 'finds nothing' ? null : { agent: own }
}

// The recorder: every `ref(id).send(...)` lands in `sends`, with responses.jsonl as it was at that moment.
const agentsOf = (world: AnswerDeliveryWorld): AnswerAgents => ({
  list: async (options) => {
    if (world.neverSettlesRead === 'listing') return new Promise<never>(() => {})
    if (world.listing !== undefined) throw world.listing
    return { entries: listedBy(world.hostAgents, options) }
  },
  ref: (agentId) => ({
    refresh: () => readOf(world, agentId),
    send: async (text, options) => {
      const responsesWhenSent = existsSync(responsesPath(world)) ? readFileSync(responsesPath(world), 'utf8') : null
      world.sends.push({ agentId, text, options, responsesWhenSent })
      if (world.neverSettles) await new Promise<never>(() => {})
      if (world.rejection !== undefined) throw world.rejection
    },
  }),
})

// Several requests are sent at the same moment: every call starts before any of them settles.
export const answerWith = async (world: AnswerDeliveryWorld, ...requests: unknown[]): Promise<void> => {
  // Checked here, not in the fake's list: the daemon swallows a failed listing, so a missing Given would pass unseen.
  assert.ok(world.hostAgents !== undefined, 'a scenario must say which agents the host has')
  // A short bound on the host reads, so a scenario whose host never settles one does not wait the default.
  const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt, hostReadTimeoutMs: 50 })
  world.before = snapshotOf(world.root)
  world.sends = []
  const workspaces = world.workspaces ?? workspaceOf(world.worktree)
  world.replies = await Promise.all(requests.map((request) => answerRequest(request, workspaces, agentsOf(world))))
  world.reply = world.replies[0] as AnswerReply
}
