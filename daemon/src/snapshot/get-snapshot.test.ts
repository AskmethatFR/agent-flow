import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { digestOf } from '@agent-flow/core/drift'
import { createGetSnapshot } from './get-snapshot'
import { hostOffsetMinutesAt } from './get-snapshot'
import type { AgentEntry, AgentListOptions, AgentSource } from './agent-status'
import type { SnapshotAgentSource, WorkspaceReading, WorkspaceSource } from './get-snapshot'
import { createGhRunner } from './ci-status'
import type { CiStatusRead, CiStatusSource } from './ci-status'
import type { GitChangesRead, GitChangesSource } from './git-changes'
import { createObservationStore } from './observation-store'
import type { ReadIo } from './read-agent-flow-file'

const now = new Date('2026-11-01T10:00:00.000Z')

let root: string
let opened: string[]
let resolved: string[]
let listed: AgentListOptions[]
let refetched: { readonly agentId: string; readonly options: unknown }[]
let ciAsked: string[]
let ciRead: () => Promise<CiStatusRead>

const headCommit = '678b2c7355d66c094c072c5dcc2cb8ec26d70c68'

const passingRollup = JSON.stringify({
  headRefOid: headCommit,
  statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }],
})

const passingCi = { origin: 'verified', source: 'gh', headCommit, state: 'passed' }

const io: ReadIo = {
  ...fs,
  realpathSync: ((path: fs.PathLike) => {
    resolved.push(String(path))
    return fs.realpathSync(path)
  }) as ReadIo['realpathSync'],
  openSync: ((path: fs.PathLike, ...rest: unknown[]) => {
    opened.push(String(path))
    return (fs.openSync as (p: fs.PathLike, ...r: unknown[]) => number)(path, ...rest)
  }) as ReadIo['openSync'],
}

const ciStatus = async (worktree: string): Promise<CiStatusRead> => {
  ciAsked.push(worktree)
  return ciRead()
}

// The home of the snapshot: a folder of the test root, never the real home.
const homeOf = (): string => join(root, 'home')

let handler: ReturnType<typeof createGetSnapshot>

// The host record holds the lines the capture hook wrote for the worktree (verified-facts.md S17).
const recordPathOf = (worktree: string): string =>
  join(
    homeOf(),
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(realpathSync(worktree)).digest('hex'),
    'verified-facts.jsonl',
  )

const writeRecord = (worktree: string, text: string): void => {
  mkdirSync(join(recordPathOf(worktree), '..'), { recursive: true })
  writeFileSync(recordPathOf(worktree), text)
}

const agentsOf = (entries: readonly AgentEntry[]): AgentSource => ({
  list: async (options) => {
    listed.push(options)
    return { entries }
  },
})

const noAgents = agentsOf([])

type TimelineEntry = { readonly item?: unknown }

const timelineAgents = (entries: readonly AgentEntry[], timeline: readonly TimelineEntry[] | Error) => ({
  list: async (options: AgentListOptions) => {
    listed.push(options)
    return { entries }
  },
  ref: (agentId: string) => ({
    timeline: {
      refetch: async (options?: unknown) => {
        refetched.push({ agentId, options })
        if (timeline instanceof Error) throw timeline
        return { entries: timeline }
      },
    },
  }),
})

const agentWithId = (id: string, worktreeRoot: string, status = 'running'): AgentEntry => ({
  agent: { id, status },
  project: { checkout: { worktreeRoot } },
})

const getSnapshot = (
  request: unknown,
  workspaces: WorkspaceSource,
  agents: SnapshotAgentSource = noAgents,
) => handler(request, workspaces, agents)

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'get-snapshot-')))
  opened = []
  resolved = []
  listed = []
  refetched = []
  ciAsked = []
  ciRead = async () => ({ status: passingRollup })
  handler = createGetSnapshot({ io, now: () => now, ciStatus, home: homeOf() })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const planWith = (issue: string, status: 'todo' | 'in_progress' | 'done'): string =>
  JSON.stringify({
    issue,
    title: `Plan ${issue}`,
    steps: [
      {
        id: 's1',
        title: 'Implementation',
        role: 'dev-a',
        status,
        origin: 'planned',
        startedAt: status === 'todo' ? null : '2026-11-01T09:00:00.000Z',
        endedAt: status === 'done' ? '2026-11-01T09:30:00.000Z' : null,
      },
    ],
  })

const worktreeWith = (name: string, plan: string): string => {
  const worktree = join(root, name)
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  writeFileSync(join(worktree, '.agent-flow', 'plan.json'), plan)
  return worktree
}

const sourceOf = (
  readings: Record<string, WorkspaceReading | null | Error>,
): WorkspaceSource => ({
  ref: (workspaceId) => ({
    refresh: async () => {
      const reading = readings[workspaceId]
      if (reading instanceof Error) throw reading
      return reading ?? null
    },
  }),
})

const at = (worktreeRoot: string | null | undefined): WorkspaceReading => ({
  project: { checkout: { worktreeRoot } },
})

const refused = { kind: 'refused', reason: 'unknown-worktree' }

describe('hostOffsetMinutesAt', () => {
  it('follows the host zone at the entry instant, DST included', () => {
    const original = process.env.TZ
    try {
      process.env.TZ = 'Europe/Paris'
      expect(hostOffsetMinutesAt(Date.parse('2026-01-15T12:00:00Z'))).toBe(60)
      expect(hostOffsetMinutesAt(Date.parse('2026-07-15T12:00:00Z'))).toBe(120)
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  it('gives zero in a UTC host', () => {
    const original = process.env.TZ
    try {
      process.env.TZ = 'UTC'
      expect(hostOffsetMinutesAt(Date.parse('2026-07-15T12:00:00Z'))).toBe(0)
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })
})

describe('getSnapshot', () => {
  it('returns the snapshot built from the worktree plan', async () => {
    const worktree = worktreeWith('a', planWith('#1', 'in_progress'))
    const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
    expect(reply).toEqual({
      kind: 'snapshot',
      snapshot: {
        issue: '#1',
        title: 'Plan #1',
        verdict: 'Step 1 of 1, Implementation for 60 min; nothing is waiting for you.',
        summary: {
          segments: ['in_progress'],
          stepPosition: 'Step 1 of 1',
          stepTitle: 'Implementation',
          stepTime: '60 min',
          waiting: 'Nothing is waiting for you.',
        },
        steps: [
          {
            id: 's1',
            title: 'Implementation',
            role: 'dev-a',
            status: 'in_progress',
            origin: 'planned',
            timeSpent: { label: '1 h', milliseconds: 3_600_000 },
            decisions: [],
            omittedDecisions: 0,
            facts: [],
            omittedFacts: 0,
            ranTool: false,
          },
        ],
        currentStepId: 's1',
        stepPosition: 'Step 1/1',
        currentAgent: null,
        // The Agents card rows core builds (agents.test.ts) pass through as they are.
        agents: expect.any(Array),
        ci: passingCi,
        unattachedFacts: [],
        omittedUnattachedFacts: 0,
        queue: [],
        omittedRequests: 0,
        pendingTotal: 0,
        requestsUnreadable: false,
        errors: [],
      },
    })
  })

  it('reflects only the plan of the worktree asked for', async () => {
    const first = worktreeWith('a', planWith('#1', 'done'))
    const second = worktreeWith('b', planWith('#2', 'in_progress'))
    const source = sourceOf({ w1: at(first), w2: at(second) })
    const one = await getSnapshot({ workspaceId: 'w1' }, source)
    const two = await getSnapshot({ workspaceId: 'w2' }, source)
    expect(one).toMatchObject({ kind: 'snapshot', snapshot: { issue: '#1', currentStepId: null } })
    expect(two).toMatchObject({ kind: 'snapshot', snapshot: { issue: '#2', currentStepId: 's1' } })
  })

  it('resolves a symlinked worktree root before reading', async () => {
    const worktree = worktreeWith('a', planWith('#1', 'todo'))
    const link = join(root, 'link')
    symlinkSync(worktree, link)
    const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(link) }))
    expect(reply).toMatchObject({ kind: 'snapshot', snapshot: { issue: '#1' } })
  })

  it('carries the worktree branch read from the resolved worktree', async () => {
    const worktree = worktreeWith('a', planWith('#142', 'todo'))
    const asked: string[] = []
    const withBranch = createGetSnapshot({
      io,
      now: () => now,
      ciStatus,
      home: homeOf(),
      gitBranch: async (path) => {
        asked.push(path)
        return 'feat/magic-link'
      },
    })
    const reply = await withBranch({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
    expect(reply).toMatchObject({
      kind: 'snapshot',
      snapshot: { issue: '#142', worktreeBranch: 'feat/magic-link', errors: [] },
    })
    expect(asked).toEqual([worktree])
  })

  it.each([
    ['no branch', async () => null],
    ['a failing read', async () => { throw new Error('git exploded') }],
  ])('leaves the worktree branch null and adds no error for %s', async (_label, source) => {
    const worktree = worktreeWith('a', planWith('#142', 'todo'))
    const withBranch = createGetSnapshot({
      io,
      now: () => now,
      ciStatus,
      home: homeOf(),
      gitBranch: source as () => Promise<string | null>,
    })
    const reply = await withBranch({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
    expect(reply).toMatchObject({
      kind: 'snapshot',
      snapshot: { issue: '#142', worktreeBranch: null, errors: [] },
    })
  })

  it('serves a snapshot with no steps or errors when plan.json is missing', async () => {
    const worktree = join(root, 'empty')
    mkdirSync(worktree)
    const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
    expect(reply).toEqual({
      kind: 'snapshot',
      snapshot: {
        issue: null,
        title: null,
        steps: [],
        currentStepId: null,
        currentAgent: null,
        ci: passingCi,
        unattachedFacts: [],
        omittedUnattachedFacts: 0,
        queue: [],
        omittedRequests: 0,
        pendingTotal: 0,
        requestsUnreadable: false,
        errors: [],
      },
    })
  })

  it('uses the clock it is given', async () => {
    const worktree = worktreeWith('a', planWith('#1', 'in_progress'))
    const later = createGetSnapshot({ io, now: () => new Date('2026-11-01T11:00:00.000Z'), ciStatus, home: homeOf() })
    const reply = await later({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
    expect(reply).toMatchObject({
      snapshot: { steps: [{ timeSpent: { label: '2 h', milliseconds: 7_200_000 } }] },
    })
  })

  describe('decisions', () => {
    const decisionLine = (step: string): string =>
      JSON.stringify({
        at: '2026-11-01T09:10:00Z',
        step,
        role: 'dev-a',
        kind: 'decision',
        title: 'Use a Map',
        why: 'safe keys',
        confidence: 'high',
      })

    const snapshotOf = async (worktree: string) => {
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      return reply.snapshot
    }

    it('groups the decisions of decisions.jsonl under their step', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeFileSync(join(worktree, '.agent-flow', 'decisions.jsonl'), `${decisionLine('s1')}\n`)
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.errors).toEqual([])
      expect(snapshot.steps[0]?.decisions).toEqual([
        { title: 'Use a Map', why: 'safe keys', rejected: [], role: 'dev-a', model: null, kind: 'decision', confidence: 'high', at: null },
      ])
      expect(snapshot.steps[0]?.facts).toEqual([
        { origin: 'declared', source: 'decisions.jsonl', label: 'Use a Map' },
      ])
    })

    it('daemon_hands_its_offset_source_to_the_snapshot', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeFileSync(join(worktree, '.agent-flow', 'decisions.jsonl'), `${decisionLine('s1')}\n`)
      const withOffset = createGetSnapshot({
        io,
        now: () => now,
        ciStatus,
        home: homeOf(),
        offsetMinutesAt: () => 120,
      })
      const reply = await withOffset({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(reply.snapshot.steps[0]?.decisions[0]?.at).toBe('11:10')
    })

    it('daemon_without_an_offset_source_shows_no_time', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeFileSync(join(worktree, '.agent-flow', 'decisions.jsonl'), `${decisionLine('s1')}\n`)
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.steps[0]?.decisions[0]?.at).toBeNull()
    })

    it('gives no decision and no error when decisions.jsonl is missing', async () => {
      const snapshot = await snapshotOf(worktreeWith('a', planWith('#1', 'todo')))
      expect(snapshot.errors).toEqual([])
      expect(snapshot.steps[0]?.decisions).toEqual([])
    })

    it('reports a symlinked decisions.jsonl as unreadable and keeps the steps', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const target = join(root, 'elsewhere.jsonl')
      writeFileSync(target, `${decisionLine('s1')}\n`)
      symlinkSync(target, join(worktree, '.agent-flow', 'decisions.jsonl'))
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.steps[0]?.decisions).toEqual([])
      expect(snapshot.errors).toEqual([
        { file: 'decisions.jsonl', location: null, field: null, message: 'cannot be read' },
      ])
    })
  })

  describe('verified facts', () => {
    const factLine = (step: string): string =>
      JSON.stringify({
        at: '2026-11-01T09:10:00.000Z',
        tool: 'vitest',
        step,
        attachment: 'role',
        role: 'dev-a',
        roleFrom: 'agent',
        passed: 1791,
        total: 1791,
        failedSuites: 0,
      })

    const vitestReport = JSON.stringify({ numTotalTests: 3, numPassedTests: 3, numFailedTestSuites: 0 })

    const snapshotOf = async (worktree: string) => {
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      return reply.snapshot
    }

    it('carries the verified fact of verified-facts.jsonl on its step', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeFileSync(join(worktree, '.agent-flow', 'verified-facts.jsonl'), `${factLine('s1')}\n`)
      writeRecord(worktree, `${factLine('s1')}\n`)
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.errors).toEqual([])
      expect(snapshot.steps[0]?.facts).toEqual([
        { origin: 'verified', source: 'vitest', label: '1791 of 1791 passed', age: '50 min ago' },
      ])
    })

    it('carries the step: null lines of verified-facts.jsonl to the issue level, in file order', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const unattached = (tool: string, passed: number): string =>
        JSON.stringify({
          at: '2026-11-01T09:10:00.000Z',
          tool,
          step: null,
          attachment: 'unattached',
          role: null,
          roleFrom: null,
          passed,
          total: 1791,
          failedSuites: 0,
        })
      const lines = [unattached('cucumber-js', 7), factLine('s1'), unattached('vitest', 9)]
      writeFileSync(join(worktree, '.agent-flow', 'verified-facts.jsonl'), `${lines.join('\n')}\n`)
      writeRecord(worktree, `${lines.join('\n')}\n`)
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.errors).toEqual([])
      expect(snapshot.unattachedFacts).toEqual([
        { origin: 'verified', source: 'cucumber-js', label: '7 of 1791 passed' },
        { origin: 'verified', source: 'vitest', label: '9 of 1791 passed' },
      ])
      expect(snapshot.steps[0]?.facts).toEqual([
        { origin: 'verified', source: 'vitest', label: '1791 of 1791 passed', age: '50 min ago' },
      ])
      expect(snapshot.steps[0]?.ranTool).toBe(true)
    })

    it('shows only the lines the host record of the home holds, and one error for each other line', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const forged = factLine('s1').replace('1791', '1790')
      writeFileSync(join(worktree, '.agent-flow', 'verified-facts.jsonl'), `${factLine('s1')}\n${forged}\n`)
      writeRecord(worktree, `${factLine('s1')}\n`)
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.steps[0]?.facts).toEqual([
        { origin: 'verified', source: 'vitest', label: '1791 of 1791 passed', age: '50 min ago' },
      ])
      expect(snapshot.errors).toEqual([
        { file: 'verified-facts.jsonl', location: 2, field: null, message: 'is not confirmed by the capture host' },
      ])
    })

    it('daemon_ages_a_host_recorded_line_and_shows_no_fact_for_an_edited_run_time', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const recorded = factLine('s1').replace('T09:10:', 'T09:58:')
      const edited = recorded.replace('T09:58:', 'T09:59:')
      writeFileSync(join(worktree, '.agent-flow', 'verified-facts.jsonl'), `${recorded}\n${edited}\n`)
      writeRecord(worktree, `${recorded}\n`)
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.steps[0]?.facts).toEqual([
        { origin: 'verified', source: 'vitest', label: '1791 of 1791 passed', age: '2 min ago' },
      ])
      expect(snapshot.errors).toEqual([
        { file: 'verified-facts.jsonl', location: 2, field: null, message: 'is not confirmed by the capture host' },
      ])
    })

    it('gives no fact and no error when verified-facts.jsonl is missing', async () => {
      const snapshot = await snapshotOf(worktreeWith('a', planWith('#1', 'todo')))
      expect(snapshot.errors).toEqual([])
      expect(snapshot.steps[0]?.facts).toEqual([])
    })

    it('opens only the six agent-flow files and reads no report at a default tool path', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      for (const report of ['reports/vitest/vitest.json', 'reports/mutation/mutation.json', '.vitest/json/output.json']) {
        mkdirSync(join(worktree, report, '..'), { recursive: true })
        writeFileSync(join(worktree, report), vitestReport)
      }
      const snapshot = await snapshotOf(worktree)
      expect([...opened].sort()).toEqual(
        ['plan.json', 'decisions.jsonl', 'verified-facts.jsonl', 'requests.jsonl', 'responses.jsonl', 'scope.json'].map((name) => join(worktree, '.agent-flow', name)).sort(),
      )
      expect(snapshot.errors).toEqual([])
      expect(snapshot.steps[0]?.facts).toEqual([])
    })
  })

  describe('queue', () => {
    it('carries the pending requests of requests.jsonl with their waiting time', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const request = { id: 'r-1', at: '2026-11-01T09:22:00Z', step: 's1', role: 'dev-a', type: 'question', text: 'Which table?', blocking: true }
      writeFileSync(join(worktree, '.agent-flow', 'requests.jsonl'), `${JSON.stringify(request)}\n`)
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      expect(reply).toMatchObject({
        snapshot: {
          queue: [
            {
              id: 'r-1',
              step: 's1',
              role: 'dev-a',
              type: 'question',
              text: 'Which table?',
              options: [],
              blocking: true,
              waitingTime: { milliseconds: 38 * 60_000, label: '38 min' },
            },
          ],
          omittedRequests: 0,
          pendingTotal: 1,
          errors: [],
        },
      })
    })

    it('flags the requests unreadable when requests.jsonl is refused whole', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      mkdirSync(join(worktree, '.agent-flow', 'requests.jsonl'))
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      expect(reply).toMatchObject({ snapshot: { queue: [], requestsUnreadable: true } })
    })

    it('leaves out a request that responses.jsonl answers', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const request = (id: string) => ({ id, at: '2026-11-01T09:22:00Z', step: 's1', role: 'dev-a', type: 'question', text: 'Which table?', blocking: true })
      writeFileSync(join(worktree, '.agent-flow', 'requests.jsonl'), `${JSON.stringify(request('r-1'))}\n${JSON.stringify(request('r-2'))}\n`)
      writeFileSync(join(worktree, '.agent-flow', 'responses.jsonl'), `${JSON.stringify({ id: 'r-1', at: '2026-11-01T09:40:00Z', answer: 'Table A' })}\n`)
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      expect(reply).toMatchObject({ snapshot: { queue: [{ id: 'r-2' }], errors: [] } })
    })
  })

  // drift-approval S1-S3: the answer record of the home clears a drift item, responses.jsonl does not.
  it('lists no drift item the answer record of the home holds, and one only responses.jsonl answers', async () => {
    const proposed = (id: string) => ({ id, title: `Step ${id}`, role: 'dev-a', status: 'todo', origin: 'proposed', startedAt: null, endedAt: null })
    const worktree = worktreeWith('a', JSON.stringify({ issue: '#1', title: 'Plan #1', steps: [proposed('s2'), proposed('s3')] }))
    const answer = (step: string) => `${JSON.stringify({ id: `drift:added_step:${digestOf(step)}`, at: '2026-11-01T09:40:00Z', answer: 'Approve' })}\n`
    writeFileSync(join(worktree, '.agent-flow', 'responses.jsonl'), answer('s3'))
    mkdirSync(join(recordPathOf(worktree), '..'), { recursive: true })
    writeFileSync(join(recordPathOf(worktree), '..', 'answers.jsonl'), answer('s2'))
    const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
    expect(reply.kind === 'snapshot' && reply.snapshot.queue.map(({ step }) => step)).toEqual(['s3'])
  })

  describe('agent state', () => {
    const agentAt = (
      worktreeRoot: string | null | undefined,
      status: string | null | undefined = 'running',
    ): AgentEntry => ({ agent: { status }, project: { checkout: { worktreeRoot } } })

    const snapshotWith = async (worktree: string, entries: readonly AgentEntry[]) => {
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agentsOf(entries))
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      return reply.snapshot
    }

    const inProgressWorktree = (name = 'a'): string => worktreeWith(name, planWith('#1', 'in_progress'))

    it('reports a running agent on the worktree as running', async () => {
      const worktree = inProgressWorktree()
      const snapshot = await snapshotWith(worktree, [agentAt(worktree, 'running')])
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'running' })
    })

    it('reports an idle agent on the worktree as stopped', async () => {
      const worktree = inProgressWorktree()
      const snapshot = await snapshotWith(worktree, [agentAt(worktree, 'idle')])
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'stopped' })
    })

    it('reports no agent when the only agent works on another worktree', async () => {
      const worktree = inProgressWorktree('a')
      const other = inProgressWorktree('b')
      const snapshot = await snapshotWith(worktree, [agentAt(other)])
      expect(snapshot.currentAgent).toBeNull()
    })

    it('reports no agent when the host lists none', async () => {
      const snapshot = await snapshotWith(inProgressWorktree(), [])
      expect(snapshot.currentAgent).toBeNull()
    })

    it('matches an agent whose worktree root is a symlink to the worktree', async () => {
      const worktree = inProgressWorktree()
      const link = join(root, 'link')
      symlinkSync(worktree, link)
      const snapshot = await snapshotWith(worktree, [agentAt(link, 'idle')])
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'stopped' })
    })

    it('does not match a sibling directory sharing the worktree path as a prefix', async () => {
      const worktree = inProgressWorktree('claude-t3-2')
      const sibling = inProgressWorktree('claude-t3-26')
      const child = join(worktree, 'child')
      mkdirSync(child)
      const snapshot = await snapshotWith(worktree, [agentAt(sibling), agentAt(child), agentAt(root)])
      expect(snapshot.currentAgent).toBeNull()
    })

    it('takes the first matching entry over a later one', async () => {
      const worktree = inProgressWorktree()
      const snapshot = await snapshotWith(worktree, [agentAt(worktree, 'idle'), agentAt(worktree, 'running')])
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'stopped' })
    })

    it('takes the first entry on the worktree even when its status is not mapped', async () => {
      const worktree = inProgressWorktree()
      const snapshot = await snapshotWith(worktree, [agentAt(worktree, 'whatever'), agentAt(worktree, 'idle')])
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'unknown' })
    })

    const unusableEntries: [string, AgentEntry][] = [
      ['has no project', { agent: { status: 'running' }, project: null }],
      ['has an absent project', { agent: { status: 'running' } }],
      ['has a null worktree root', agentAt(null)],
      ['has a relative worktree root', agentAt('relative/path')],
      ['has a worktree root that does not exist', agentAt('/nonexistent/af41-worktree')],
    ]
    it.each(unusableEntries)('skips an entry that %s and keeps looking', async (_, unusable) => {
      const worktree = inProgressWorktree()
      const snapshot = await snapshotWith(worktree, [unusable, agentAt(worktree, 'idle')])
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'stopped' })
    })

    it.each([
      ['an empty object', {}],
      ['a number', 42],
    ])('reports no agent and no error when the matching entry has %s as its status', async (_, status) => {
      const worktree = inProgressWorktree()
      const entry = { agent: { status }, project: { checkout: { worktreeRoot: worktree } } } as unknown as AgentEntry
      const snapshot = await snapshotWith(worktree, [entry])
      expect(snapshot.currentAgent).toBeNull()
      expect(snapshot.errors).toEqual([])
    })

    it('resolves no path an entry without an absolute worktree root supplies', async () => {
      const worktree = inProgressWorktree()
      const noRoots: AgentEntry[] = [
        agentAt(null),
        agentAt('relative/path'),
        { agent: { status: 'running' }, project: null },
      ]
      await snapshotWith(worktree, noRoots)
      expect(resolved.filter((path) => !path.startsWith(worktree) && path !== homeOf())).toEqual([])
    })

    it.each([
      ['null', { status: null }],
      ['missing', {}],
    ])('reports no agent when the matching entry has a %s status', async (_, agent) => {
      const worktree = inProgressWorktree()
      const entry: AgentEntry = { agent, project: { checkout: { worktreeRoot: worktree } } }
      const snapshot = await snapshotWith(worktree, [entry])
      expect(snapshot.currentAgent).toBeNull()
    })

    it('asks the host once, for the most recently updated agents, one page of 100', async () => {
      const worktree = inProgressWorktree()
      await snapshotWith(worktree, [agentAt(worktree)])
      expect(listed).toEqual([{ sort: [{ key: 'updated_at', direction: 'desc' }], page: { limit: 100 } }])
    })

    it('reports no agent and leaves the plan alone when no step is in progress', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const snapshot = await snapshotWith(worktree, [agentAt(worktree)])
      expect(snapshot.currentAgent).toBeNull()
      expect(snapshot.errors).toEqual([])
    })

    const failures: [string, AgentSource][] = [
      ['rejects', { list: async () => Promise.reject(new Error('boom /secret/path')) }],
      [
        'throws synchronously',
        {
          list: () => {
            throw new Error('boom /secret/path')
          },
        },
      ],
      ['resolves an empty object', { list: async () => ({}) as { entries: AgentEntry[] } }],
      ['resolves null entries', { list: async () => ({ entries: null }) as unknown as { entries: AgentEntry[] } }],
    ]
    it.each(failures)('keeps the snapshot intact and adds one error when the host list %s', async (_, agents) => {
      const worktree = inProgressWorktree()
      const baseline = await snapshotWith(worktree, [])
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      expect(reply).toEqual({
        kind: 'snapshot',
        snapshot: {
          ...baseline,
          currentAgent: null,
          errors: [{ file: 'agent-state', location: null, field: null, message: 'cannot be read from the host' }],
        },
      })
      expect(JSON.stringify(reply)).not.toContain('secret')
    })

    it('puts nothing but role and state of the host agent in the reply', async () => {
      const worktree = inProgressWorktree()
      const planted = {
        agent: {
          status: 'running',
          title: 'sentinel-title',
          cwd: '/sentinel/cwd',
          lastError: 'sentinel-last-error',
          pendingPermissions: ['sentinel-permission'],
          labels: { sentinel: 'label' },
        },
        project: {
          checkout: {
            worktreeRoot: worktree,
            currentBranch: 'sentinel-branch',
            cwd: '/sentinel/checkout-cwd',
            remoteUrl: 'sentinel-remote',
          },
        },
      }
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agentsOf([planted]))
      expect(JSON.stringify(reply)).not.toContain('sentinel')
      expect(reply).toMatchObject({ snapshot: { currentAgent: { role: 'dev-a', state: 'running' } } })
    })
  })

  describe('CI status', () => {
    const snapshotOf = async (worktree: string, agents: AgentSource = noAgents) => {
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      return reply.snapshot
    }

    const inProgressWorktree = (): string => worktreeWith('a', planWith('#1', 'in_progress'))

    const rollupWith = (conclusion: string): string =>
      JSON.stringify({
        headRefOid: headCommit,
        statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion }],
      })

    const failingGh = (error: Error & { code?: unknown }, stderr: string): CiStatusSource =>
      createGhRunner(
        (_file, _args, _options, callback) => {
          callback(error, '', stderr)
          return undefined
        },
        '/usr/bin/gh',
        {},
      )

    it('branch_without_pull_request_yields_no_ci_fact_and_no_error', async () => {
      const worktree = inProgressWorktree()
      const baseline = await snapshotOf(worktree)
      const withGh = createGetSnapshot({
        io,
        now: () => now,
        ciStatus: failingGh(
          Object.assign(new Error('Command failed'), { code: 1 }),
          'no pull requests found for branch "feature/x"\n',
        ),
        home: homeOf(),
      })
      const reply = await withGh({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
      expect(reply).toEqual({ kind: 'snapshot', snapshot: { ...baseline, ci: null, errors: [] } })
    })

    it('gh_missing_still_adds_ci_status_error', async () => {
      const worktree = inProgressWorktree()
      const baseline = await snapshotOf(worktree)
      const withGh = createGetSnapshot({
        io,
        now: () => now,
        ciStatus: failingGh(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }), ''),
        home: homeOf(),
      })
      const reply = await withGh({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
      expect(reply).toEqual({
        kind: 'snapshot',
        snapshot: {
          ...baseline,
          ci: null,
          errors: [{ file: 'ci-status', location: null, field: null, message: 'gh is not installed' }],
        },
      })
    })

    it('hands the raw status of gh to core, which maps it to the CI fact', async () => {
      ciRead = async () => ({ status: rollupWith('FAILURE') })
      const snapshot = await snapshotOf(inProgressWorktree())
      expect(snapshot.ci).toEqual({ ...passingCi, state: 'failed' })
      expect(snapshot.errors).toEqual([])
    })

    it('asks for the status once, from the resolved worktree', async () => {
      const worktree = inProgressWorktree()
      const link = join(root, 'link')
      symlinkSync(worktree, link)
      await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(link) }))
      expect(ciAsked).toEqual([worktree])
    })

    it('does not ask for the status when the worktree is refused', async () => {
      await getSnapshot({ workspaceId: 'unknown' }, sourceOf({ w1: at(inProgressWorktree()) }))
      expect(ciAsked).toEqual([])
    })

    it('lets core report a status it cannot use, as the only CI error', async () => {
      ciRead = async () => ({ status: 'not json' })
      const snapshot = await snapshotOf(inProgressWorktree())
      expect(snapshot.ci).toBeNull()
      expect(snapshot.errors).toEqual([
        { file: 'ci-status', location: null, field: null, message: 'is not valid JSON' },
      ])
    })

    const failures: [string, () => Promise<CiStatusRead>, string][] = [
      ['gh is missing', async () => ({ unavailable: 'gh-missing' }), 'gh is not installed'],
      ['gh fails', async () => ({ unavailable: 'gh-failed' }), 'cannot be read from gh'],
      ['the runner rejects', () => Promise.reject(new Error('boom /secret/path')), 'cannot be read from gh'],
      [
        'the runner throws synchronously',
        () => {
          throw new Error('boom /secret/path')
        },
        'cannot be read from gh',
      ],
    ]
    it.each(failures)('keeps the snapshot intact and adds one error when %s', async (_, read, message) => {
      const worktree = inProgressWorktree()
      const baseline = await snapshotOf(worktree)
      ciRead = read
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
      expect(reply).toEqual({
        kind: 'snapshot',
        snapshot: { ...baseline, ci: null, errors: [{ file: 'ci-status', location: null, field: null, message }] },
      })
      expect(JSON.stringify(reply)).not.toContain('secret')
    })

    it('adds the CI error after the agent state error when both reads fail', async () => {
      const worktree = inProgressWorktree()
      ciRead = async () => ({ unavailable: 'gh-failed' })
      const failing: AgentSource = { list: async () => Promise.reject(new Error('boom')) }
      const snapshot = await snapshotOf(worktree, failing)
      expect(snapshot.errors.map(({ file }) => file)).toEqual(['agent-state', 'ci-status'])
      expect(snapshot.steps).toHaveLength(1)
    })

    it('still reads the agent state and the CI status when the other one fails', async () => {
      const worktree = inProgressWorktree()
      ciRead = async () => ({ unavailable: 'gh-failed' })
      const running: AgentEntry = { agent: { status: 'running' }, project: at(worktree).project }
      const snapshot = await snapshotOf(worktree, agentsOf([running]))
      expect(snapshot.currentAgent).toEqual({ role: 'dev-a', state: 'running' })
      expect(snapshot.errors.map(({ file }) => file)).toEqual(['ci-status'])
    })
  })

  // out-of-scope S1: the host's run record names the scope and the target ref; git lists what changed since the
  // merge-base of HEAD and that ref.
  describe('changes git lists', () => {
    const base = 'a'.repeat(40)
    let gitAsked: [string, string, string][]
    let gitRead: () => Promise<GitChangesRead>

    const scopeRunsPathOf = (worktree: string): string =>
      join(homeOf(), '.local/state/agent-flow/worktrees', createHash('sha256').update(realpathSync(worktree)).digest('hex'), 'scope-runs.jsonl')

    const writeScopeRuns = (worktree: string, text: string): void => {
      mkdirSync(join(scopeRunsPathOf(worktree), '..'), { recursive: true })
      writeFileSync(scopeRunsPathOf(worktree), text)
    }

    const scopeRun = (target = 'origin/main'): string =>
      `${JSON.stringify({ at: '2026-11-01T09:00:00.000Z', invoker: 'pm', base, target, scope: JSON.stringify({ issue: '#1', paths: ['core/**'] }) })}\n`

    const gitChanges: GitChangesSource = (worktree, target, recorded) => {
      gitAsked.push([worktree, target, recorded])
      return gitRead()
    }

    beforeEach(() => {
      gitAsked = []
      gitRead = async () => ({ changes: 'core/a.ts\0daemon/src/main.ts\0', untracked: '' })
      handler = createGetSnapshot({ io, now: () => now, ciStatus, home: homeOf(), gitChanges })
    })

    const snapshotOf = async (worktree: string) => {
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      return reply.snapshot
    }

    const outOfScope = (snapshot: { queue: readonly { type: string; text: string; step: string | null }[] }) =>
      snapshot.queue.filter(({ type }) => type === 'out_of_scope').map(({ text, step }) => [text, step])

    it('asks git once, from the resolved worktree, for the recorded target, and lists each path outside the scope', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun('origin/release/2'))
      const link = join(root, 'link')
      symlinkSync(worktree, link)
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(link) }))
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(gitAsked).toEqual([[worktree, 'origin/release/2', base]])
      expect(outOfScope(reply.snapshot)).toEqual([['daemon/src/main.ts', null]])
      expect(reply.snapshot.errors).toEqual([])
    })

    // scenario-drift S1: the .feature diff git gave reaches core, which lists the changed scenario.
    it('lists a scenario the .feature diff git gave shows changed', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun())
      const features = ['diff --git a/f.feature b/f.feature', '+++ b/f.feature', '@@ -1,3 +1,3 @@', ' @scenario:S4', ' Scenario: s', '-  Then old', '+  Then new', ''].join('\n')
      gitRead = async () => ({ changes: 'core/f.feature\0', untracked: '', features })
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.queue.filter(({ type }) => type === 'out_of_spec').map(({ text }) => text)).toEqual(['f.feature, scenario S4: a step changed'])
    })

    // Security F3: a failed .feature diff still lists each path outside the scope, and adds its own error.
    it('lists the out-of-scope paths and adds the features-only error when the .feature diff could not be read', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun())
      const featureError = { file: 'git-changes', location: null, field: null, message: 'the .feature diff cannot be read from git, so no changed scenario is read' }
      gitRead = async () => ({ changes: 'daemon/x.feature\0', untracked: '', featureError })
      const snapshot = await snapshotOf(worktree)
      expect(outOfScope(snapshot)).toEqual([['daemon/x.feature', null]])
      expect(snapshot.errors).toEqual([featureError])
    })

    it('lists one lost_base item and no error when git says the recorded base is no longer an ancestor (S12)', async () => {
      gitRead = async () => ({ baseLost: true })
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun())
      const snapshot = await snapshotOf(worktree)
      expect(snapshot.queue.map(({ type, options }) => [type, options])).toEqual([['lost_base', ['Acknowledge']]])
      expect(snapshot.errors).toEqual([])
    })

    it('asks git nothing and lists nothing while no scope run is recorded', async () => {
      const snapshot = await snapshotOf(worktreeWith('a', planWith('#1', 'todo')))
      expect(gitAsked).toEqual([])
      expect(outOfScope(snapshot)).toEqual([])
      expect(snapshot.errors).toEqual([])
    })

    it('asks git nothing and gives the record error when a recorded run cannot be trusted', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun('main'))
      const snapshot = await snapshotOf(worktree)
      expect(gitAsked).toEqual([])
      expect(snapshot.errors).toMatchObject([{ file: 'scope-runs', location: 1, field: 'target' }])
    })

    it('lists nothing out of scope when the daemon has no git runner', async () => {
      handler = createGetSnapshot({ io, now: () => now, ciStatus, home: homeOf() })
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun())
      const snapshot = await snapshotOf(worktree)
      expect(outOfScope(snapshot)).toEqual([])
      expect(snapshot.errors).toEqual([])
    })

    it.each<[string, () => Promise<GitChangesRead>, string]>([
      ['git is missing', async () => ({ unavailable: 'git-missing' }), 'git is not installed'],
      ['git fails', async () => ({ unavailable: 'git-failed' }), 'cannot be read from git'],
      ['the runner rejects', () => Promise.reject(new Error('boom /secret/path')), 'cannot be read from git'],
      [
        'the runner throws synchronously',
        () => {
          throw new Error('boom /secret/path')
        },
        'cannot be read from git',
      ],
    ])('keeps the rest of the snapshot and adds one git-changes error when %s', async (_, read, message) => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      writeScopeRuns(worktree, scopeRun())
      gitRead = async () => ({ changes: '', untracked: '' })
      const baseline = await snapshotOf(worktree)
      gitRead = read
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }))
      expect(reply).toEqual({
        kind: 'snapshot',
        snapshot: { ...baseline, errors: [{ file: 'git-changes', location: null, field: null, message }] },
      })
      expect(JSON.stringify(reply)).not.toContain('secret')
    })
  })

  describe('standard steps', () => {
    const configHome = (): string => join(root, 'config')
    const planWithProposed = JSON.stringify({
      issue: '#40',
      title: 'Plan #40',
      steps: ['Implementation', 'Documentation capture', 'Refactor the logger'].map((title, index) => ({
        id: `s${index + 1}`,
        title,
        role: 'dev-a',
        status: index === 0 ? 'in_progress' : 'todo',
        origin: index === 0 ? 'planned' : 'proposed',
        startedAt: index === 0 ? '2026-11-01T09:00:00.000Z' : null,
        endedAt: null,
      })),
    })

    beforeEach(() => {
      mkdirSync(join(configHome(), 'agent-flow'), { recursive: true })
      writeFileSync(join(configHome(), 'agent-flow', 'standard-steps.json'), '{"titles":["Documentation capture"]}')
    })

    it("lists no proposed step whose title the operator's standard steps file under XDG_CONFIG_HOME holds", async () => {
      const worktree = worktreeWith('a', planWithProposed)
      const withEnv = createGetSnapshot({ io, now: () => now, ciStatus, home: homeOf(), env: { XDG_CONFIG_HOME: configHome() } })
      const reply = await withEnv({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
      expect(reply.kind === 'snapshot' && reply.snapshot.queue.map(({ step }) => step)).toEqual(['s3'])
    })

    it('reads no standard step title from a config folder inside the snapshotted worktree, and says so', async () => {
      const worktree = worktreeWith('a', planWithProposed)
      const inside = join(worktree, '.config')
      mkdirSync(join(inside, 'agent-flow'), { recursive: true })
      writeFileSync(join(inside, 'agent-flow', 'standard-steps.json'), '{"titles":["Documentation capture"]}')
      const withEnv = createGetSnapshot({ io, now: () => now, ciStatus, home: homeOf(), env: { XDG_CONFIG_HOME: inside } })
      const reply = await withEnv({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), noAgents)
      expect(reply.kind === 'snapshot' && reply.snapshot.queue.map(({ step }) => step)).toEqual(['s2', 's3'])
      expect(reply.kind === 'snapshot' && reply.snapshot.errors).toEqual([
        { file: 'standard-steps.json', location: null, field: null, message: 'cannot be read' },
      ])
    })
  })

  describe('refusal', () => {
    const cases: [string, Record<string, WorkspaceReading | null | Error>][] = [
      ['the host returns no workspace', { w1: null }],
      ['the workspace has no project', { w1: {} }],
      ['the worktree root is null', { w1: at(null) }],
      ['the worktree root is absent', { w1: at(undefined) }],
      ['the worktree root is empty', { w1: at('') }],
      ['the worktree root is relative', { w1: at('relative/path') }],
      ['the worktree root does not exist', { w1: at('/nonexistent/af18-worktree') }],
      ['the host rejects the lookup', { w1: new Error('boom /secret/path') }],
    ]
    it.each(cases)('refuses with a value when %s, and reads no plan', async (_, readings) => {
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf(readings))
      expect(reply).toEqual(refused)
      expect(opened).toEqual([])
      expect(listed).toEqual([])
      expect(resolved.filter((path) => !path.includes('af18-worktree'))).toEqual([])
    })

    it('refuses when the host resolves undefined', async () => {
      const source: WorkspaceSource = {
        ref: () => ({ refresh: async () => undefined }),
      }
      expect(await getSnapshot({ workspaceId: 'w1' }, source)).toEqual(refused)
    })

    it('refuses when ref itself throws', async () => {
      const exploding: WorkspaceSource = {
        ref: () => {
          throw new Error('no ref')
        },
      }
      expect(await getSnapshot({ workspaceId: 'w1' }, exploding)).toEqual(refused)
    })

    it('refuses an id the host does not know', async () => {
      const reply = await getSnapshot({ workspaceId: 'other' }, sourceOf({ w1: at(root) }))
      expect(reply).toEqual(refused)
    })

    it.each([
      ['a missing id', {}],
      ['an empty id', { workspaceId: '' }],
      ['a non-string id', { workspaceId: 7 }],
      ['an over-long id', { workspaceId: 'x'.repeat(257) }],
      ['an extra key', { workspaceId: 'w1', path: '/etc' }],
      ['null', null],
    ])('refuses %s without calling the host', async (_, input) => {
      let called = false
      const source: WorkspaceSource = {
        ref: () => {
          called = true
          return { refresh: async () => null }
        },
      }
      expect(await getSnapshot(input, source)).toEqual(refused)
      expect(called).toBe(false)
      expect(listed).toEqual([])
    })

    it('accepts an id of exactly 256 characters', async () => {
      const worktree = worktreeWith('a', planWith('#1', 'todo'))
      const id = 'x'.repeat(256)
      const reply = await getSnapshot({ workspaceId: id }, sourceOf({ [id]: at(worktree) }))
      expect(reply).toMatchObject({ kind: 'snapshot' })
    })

    it('passes the workspace id to the host', async () => {
      const seen: string[] = []
      const source: WorkspaceSource = {
        ref: (id) => {
          seen.push(id)
          return { refresh: async () => null }
        },
      }
      await getSnapshot({ workspaceId: 'w-42' }, source)
      expect(seen).toEqual(['w-42'])
    })
  })

  describe('observed sub-agent launches', () => {
    const launch = (
      subAgentType: string,
      description: string,
      status = 'running',
    ): TimelineEntry => ({
      item: {
        type: 'tool_call',
        callId: `call-${description}`,
        name: 'Agent',
        status,
        error: null,
        detail: { type: 'sub_agent', subAgentType, description, log: '', actions: [] },
      },
    })

    const question = (text: string, status = 'running'): TimelineEntry => ({
      item: {
        type: 'tool_call',
        callId: 'question-1',
        name: 'AskUserQuestion',
        status,
        error: null,
        detail: { type: 'plain_text', label: 'Question', text },
      },
    })

    const planlessWithAgent = (name = 'plain'): string => {
      const worktree = join(root, name)
      mkdirSync(worktree)
      return worktree
    }

    const polling = (clock: { current: Date }) => {
      const inner = createGetSnapshot({ io, now: () => clock.current, ciStatus, home: homeOf() })
      const observations = createObservationStore({ now: () => clock.current })
      return (request: unknown, workspaces: WorkspaceSource, agents: SnapshotAgentSource) =>
        inner(request, workspaces, observations.observing(agents))
    }

    const pollingStore = (clock: { current: Date }) => {
      const inner = createGetSnapshot({ io, now: () => clock.current, ciStatus, home: homeOf() })
      const observations = createObservationStore({ now: () => clock.current })
      const poll = (request: unknown, workspaces: WorkspaceSource, agents: SnapshotAgentSource) =>
        inner(request, workspaces, observations.observing(agents))
      return { poll, observations }
    }

    it('live_launch_has_time', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391')],
      )
      const workspaces = sourceOf({ w1: at(worktree) })
      const first = await poll({ workspaceId: 'w1' }, workspaces, agents)
      expect(first).toMatchObject({ snapshot: { steps: [{ timeSpent: { milliseconds: 0, label: '< 1 min' } }] } })
      clock.current = new Date('2026-11-01T10:03:00.000Z')
      const reply = await poll({ workspaceId: 'w1' }, workspaces, agents)
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(reply.snapshot.steps[0]?.timeSpent).toEqual({ milliseconds: 180_000, label: '3 min' })
    })

    it('live_completion_ends_time', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const live = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391')],
      )
      await poll({ workspaceId: 'w1' }, workspaces, live)
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      const done = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391', 'completed')],
      )
      const completed = await poll({ workspaceId: 'w1' }, workspaces, done)
      if (completed.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(completed.snapshot.steps[0]?.timeSpent).toEqual({ milliseconds: 120_000, label: '2 min' })
      clock.current = new Date('2026-11-01T10:07:00.000Z')
      const again = await poll({ workspaceId: 'w1' }, workspaces, done)
      if (again.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(again.snapshot.steps[0]?.timeSpent).toEqual({ milliseconds: 120_000, label: '2 min' })
    })

    it('first_read_has_no_time', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const history = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Older lane', 'completed')],
      )
      const reply = await poll({ workspaceId: 'w1' }, workspaces, history)
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(reply.snapshot.steps[0]?.role).toBe('agentic-team:dev-mid')
      expect(reply.snapshot.steps[0]?.timeSpent).toBeNull()
    })

    it('gap_read_has_no_time', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const live = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391')],
      )
      await poll({ workspaceId: 'w1' }, workspaces, live)
      clock.current = new Date('2026-11-01T10:01:00.000Z')
      await poll({ workspaceId: 'w1' }, workspaces, timelineAgents([agentWithId('a1', worktree)], new Error('boom')))
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      const done = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391', 'completed')],
      )
      const reply = await poll({ workspaceId: 'w1' }, workspaces, done)
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(reply.snapshot.steps[0]?.timeSpent).toBeNull()
    })

    it('evicted_agent_is_history', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const running = [launch('agentic-team:dev-mid', 'Dev lane T1 #1391')]
      const done = [launch('agentic-team:dev-mid', 'Dev lane T1 #1391', 'completed')]
      const pollOf = (id: string, entries: readonly TimelineEntry[]) =>
        poll({ workspaceId: 'w1' }, workspaces, timelineAgents([agentWithId(id, worktree)], entries))
      await pollOf('a1', running)
      for (let n = 2; n <= 50; n += 1) await pollOf(`a${n}`, running)
      clock.current = new Date('2026-11-01T10:01:00.000Z')
      const kept = await pollOf('a1', running)
      if (kept.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(kept.snapshot.steps[0]?.timeSpent).toEqual({ milliseconds: 60_000, label: '1 min' })
      await pollOf('a51', running)
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      const evicted = await pollOf('a2', done)
      if (evicted.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(evicted.snapshot.steps[0]?.timeSpent).toBeNull()
    })

    it('answered_question_on_step', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      await poll(
        { workspaceId: 'w1' },
        workspaces,
        timelineAgents(
          [agentWithId('a1', worktree)],
          [launch('agentic-team:dev-mid', 'Dev lane'), question('Which table?\norders')],
        ),
      )
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      const reply = await poll(
        { workspaceId: 'w1' },
        workspaces,
        timelineAgents(
          [agentWithId('a1', worktree)],
          [launch('agentic-team:dev-mid', 'Dev lane'), question('Which table?\norders', 'completed')],
        ),
      )
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [
            {
              facts: [
                {
                  origin: 'observed',
                  source: 'AskUserQuestion',
                  label: 'Question: Which table? - Answer: orders - 10:02 UTC',
                },
              ],
            },
          ],
          unattachedFacts: [],
        },
      })

      const other = planlessWithAgent('plain-unattached')
      const otherPoll = polling(clock)
      const otherWorkspaces = sourceOf({ w2: at(other) })
      clock.current = new Date('2026-11-01T11:00:00.000Z')
      await otherPoll(
        { workspaceId: 'w2' },
        otherWorkspaces,
        timelineAgents(
          [agentWithId('a2', other)],
          [launch('agentic-team:dev-mid', 'Other lane'), question('Which table?\ninvoices')],
        ),
      )
      clock.current = new Date('2026-11-01T11:01:00.000Z')
      await otherPoll(
        { workspaceId: 'w2' },
        otherWorkspaces,
        timelineAgents(
          [agentWithId('a2', other)],
          [launch('agentic-team:dev-mid', 'Other lane', 'completed'), question('Which table?\ninvoices')],
        ),
      )
      clock.current = new Date('2026-11-01T11:02:00.000Z')
      const unattached = await otherPoll(
        { workspaceId: 'w2' },
        otherWorkspaces,
        timelineAgents(
          [agentWithId('a2', other)],
          [launch('agentic-team:dev-mid', 'Other lane', 'completed'), question('Which table?\ninvoices', 'completed')],
        ),
      )
      expect(unattached).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [{ facts: [] }],
          unattachedFacts: [
            {
              origin: 'observed',
              source: 'AskUserQuestion',
              label: 'Question: Which table? - Answer: invoices - 11:02 UTC',
            },
          ],
        },
      })
    })

    it('resolved_request_is_fact', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const { poll, observations } = pollingStore(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane')],
      )
      await poll({ workspaceId: 'w1' }, workspaces, agents)
      observations.recordPermissionEvent({
        type: 'requested',
        agentId: 'a1',
        workspaceId: 'w1',
        request: { id: 'perm-allow', name: 'Bash', kind: 'tool' },
      })
      observations.recordPermissionEvent({
        type: 'requested',
        agentId: 'a1',
        workspaceId: 'w1',
        request: { id: 'perm-deny', name: 'Edit', kind: 'tool' },
      })
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-allow',
        resolution: { behavior: 'allow' },
      })
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-deny',
        resolution: { behavior: 'deny' },
      })
      const reply = await poll({ workspaceId: 'w1' }, workspaces, agents)
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [
            {
              facts: [
                {
                  origin: 'observed',
                  source: 'agent.permission_resolved',
                  label: 'Permission Bash: allowed - 10:02 UTC',
                },
                {
                  origin: 'observed',
                  source: 'agent.permission_resolved',
                  label: 'Permission Edit: denied - 10:02 UTC',
                },
              ],
            },
          ],
          unattachedFacts: [],
        },
      })
    })

    it('input_never_kept', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const { poll, observations } = pollingStore(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane')],
      )
      await poll({ workspaceId: 'w1' }, workspaces, agents)
      const request = {
        id: 'perm-1',
        name: 'Bash',
        kind: 'tool',
        input: { command: 'sentinel-input' },
        title: 'sentinel-title',
        description: 'sentinel-description',
      }
      observations.recordPermissionEvent({ type: 'requested', agentId: 'a1', workspaceId: 'w1', request })
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      const resolution = {
        behavior: 'allow',
        message: 'sentinel-message',
        updatedInput: { command: 'sentinel-updated' },
      }
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-1',
        resolution,
      })
      const reply = await poll({ workspaceId: 'w1' }, workspaces, agents)
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [
            {
              facts: [
                {
                  origin: 'observed',
                  source: 'agent.permission_resolved',
                  label: 'Permission Bash: allowed - 10:02 UTC',
                },
              ],
            },
          ],
        },
      })
      expect(JSON.stringify(reply)).not.toContain('sentinel')
    })

    it('orphan_dropped', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const { poll, observations } = pollingStore(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane')],
      )
      await poll({ workspaceId: 'w1' }, workspaces, agents)
      observations.recordPermissionEvent({
        type: 'requested',
        agentId: 'a1',
        workspaceId: 'w1',
        request: { id: 'perm-ok', name: 'Bash', kind: 'tool' },
      })
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-ok',
        resolution: { behavior: 'allow' },
      })
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-ok',
        resolution: { behavior: 'deny' },
      })
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-missing',
        resolution: { behavior: 'allow' },
      })
      observations.recordPermissionEvent({
        type: 'requested',
        agentId: 'a1',
        workspaceId: null,
        request: { id: 'perm-noworkspace', name: 'Bash', kind: 'tool' },
      })
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: null,
        requestId: 'perm-noworkspace',
        resolution: { behavior: 'allow' },
      })
      observations.recordPermissionEvent({
        type: 'requested',
        agentId: 'a1',
        workspaceId: 'w1',
        request: { id: 'perm-question', name: 'AskUserQuestion', kind: 'question' },
      })
      observations.recordPermissionEvent({
        type: 'resolved',
        agentId: 'a1',
        workspaceId: 'w1',
        requestId: 'perm-question',
        resolution: { behavior: 'allow' },
      })
      const reply = await poll({ workspaceId: 'w1' }, workspaces, agents)
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [
            {
              facts: [
                {
                  origin: 'observed',
                  source: 'agent.permission_resolved',
                  label: 'Permission Bash: allowed - 10:02 UTC',
                },
              ],
            },
          ],
          unattachedFacts: [],
        },
      })
    })

    it('caps_evict_oldest', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const { poll, observations } = pollingStore(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane')],
      )
      const request = (id: string, name: string) =>
        observations.recordPermissionEvent({
          type: 'requested',
          agentId: 'a1',
          workspaceId: 'w1',
          request: { id, name, kind: 'tool' },
        })
      const resolve = (requestId: string) =>
        observations.recordPermissionEvent({
          type: 'resolved',
          agentId: 'a1',
          workspaceId: 'w1',
          requestId,
          resolution: { behavior: 'allow' },
        })
      const pollLabels = async () => {
        const reply = await poll({ workspaceId: 'w1' }, workspaces, agents)
        if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
        return reply.snapshot.steps[0]?.facts.map((fact) => fact.label) ?? []
      }
      await poll({ workspaceId: 'w1' }, workspaces, agents)
      for (let n = 1; n <= 20; n += 1) request(`p-${n}`, `tool-p-${n}`)
      clock.current = new Date('2026-11-01T10:01:00.000Z')
      resolve('p-1')
      resolve('p-20')
      expect(await pollLabels()).toEqual([
        'Permission tool-p-1: allowed - 10:01 UTC',
        'Permission tool-p-20: allowed - 10:01 UTC',
      ])
      request('p-21', 'tool-p-21')
      request('p-22', 'tool-p-22')
      request('p-23', 'tool-p-23')
      clock.current = new Date('2026-11-01T10:02:00.000Z')
      resolve('p-2')
      resolve('p-23')
      expect(await pollLabels()).toEqual([
        'Permission tool-p-1: allowed - 10:01 UTC',
        'Permission tool-p-20: allowed - 10:01 UTC',
        'Permission tool-p-23: allowed - 10:02 UTC',
      ])
      clock.current = new Date('2026-11-01T10:03:00.000Z')
      for (let n = 1; n <= 47; n += 1) {
        request(`q-${n}`, `tool-q-${n}`)
        resolve(`q-${n}`)
      }
      const atCap = await pollLabels()
      expect(atCap).toHaveLength(50)
      expect(atCap[0]).toBe('Permission tool-p-1: allowed - 10:01 UTC')
      expect(atCap[49]).toBe('Permission tool-q-47: allowed - 10:03 UTC')
      clock.current = new Date('2026-11-01T10:04:00.000Z')
      request('q-48', 'tool-q-48')
      resolve('q-48')
      const overCap = await pollLabels()
      expect(overCap).toHaveLength(50)
      expect(overCap).not.toContain('Permission tool-p-1: allowed - 10:01 UTC')
      expect(overCap[0]).toBe('Permission tool-p-20: allowed - 10:01 UTC')
      expect(overCap[49]).toBe('Permission tool-q-48: allowed - 10:04 UTC')
    })

    it('names_source_and_time', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T09:03:00.000Z') }
      const poll = polling(clock)
      const workspaces = sourceOf({ w1: at(worktree) })
      await poll(
        { workspaceId: 'w1' },
        workspaces,
        timelineAgents(
          [agentWithId('a1', worktree)],
          [launch('agentic-team:dev-mid', 'Dev lane'), question('Which table?\norders')],
        ),
      )
      clock.current = new Date('2026-11-01T09:05:00.000Z')
      const reply = await poll(
        { workspaceId: 'w1' },
        workspaces,
        timelineAgents(
          [agentWithId('a1', worktree)],
          [launch('agentic-team:dev-mid', 'Dev lane'), question('Which table?\norders', 'completed')],
        ),
      )
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(reply.snapshot.steps[0]?.facts).toEqual([
        {
          origin: 'observed',
          source: 'AskUserQuestion',
          label: 'Question: Which table? - Answer: orders - 09:05 UTC',
        },
      ])
    })

    it('running_question_not_listed', async () => {
      const worktree = planlessWithAgent()
      const clock = { current: new Date('2026-11-01T10:00:00.000Z') }
      const poll = polling(clock)
      const reply = await poll(
        { workspaceId: 'w1' },
        sourceOf({ w1: at(worktree) }),
        timelineAgents(
          [agentWithId('a1', worktree)],
          [launch('agentic-team:dev-mid', 'Dev lane'), question('Which table?\norders')],
        ),
      )
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      expect(reply.snapshot.steps[0]?.facts).toEqual([])
      expect(reply.snapshot.unattachedFacts).toEqual([])
    })

    it('launches_become_steps', async () => {
      const worktree = planlessWithAgent()
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391')],
      )
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      expect(reply).toEqual({
        kind: 'snapshot',
        snapshot: {
          issue: null,
          title: null,
          steps: [
            {
              id: 'observed-1',
              title: 'Dev lane T1 #1391',
              role: 'agentic-team:dev-mid',
              status: 'in_progress',
              origin: 'observed',
              timeSpent: null,
              decisions: [],
              omittedDecisions: 0,
              facts: [],
              omittedFacts: 0,
              ranTool: false,
            },
          ],
          currentStepId: 'observed-1',
          currentAgent: null,
          ci: passingCi,
          unattachedFacts: [],
          omittedUnattachedFacts: 0,
          queue: [],
          omittedRequests: 0,
          pendingTotal: 0,
          requestsUnreadable: false,
          errors: [],
          stepSource: 'observed',
        },
      })
      expect(refetched).toEqual([
        { agentId: 'a1', options: { direction: 'tail', limit: 200 } },
      ])
    })

    it('latest_running_is_current', async () => {
      const worktree = planlessWithAgent()
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [
          launch('agentic-team:dev-mid', 'First', 'running'),
          launch('agentic-team:qa', 'Second', 'completed'),
          launch('agentic-team:dev-senior', 'Third', 'running'),
          launch('agentic-team:pm', 'Fourth', 'failed'),
        ],
      )
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      const { steps, currentStepId } = reply.snapshot
      expect(steps.map(({ id, role, title, status, origin }) => ({ id, role, title, status, origin }))).toEqual([
        { id: 'observed-1', role: 'agentic-team:dev-mid', title: 'First', status: 'in_progress', origin: 'observed' },
        { id: 'observed-2', role: 'agentic-team:qa', title: 'Second', status: 'done', origin: 'observed' },
        { id: 'observed-3', role: 'agentic-team:dev-senior', title: 'Third', status: 'in_progress', origin: 'observed' },
        { id: 'observed-4', role: 'agentic-team:pm', title: 'Fourth', status: 'done', origin: 'observed' },
      ])
      expect(currentStepId).toBe('observed-3')
    })

    it('other_text_never_in_reply', async () => {
      const worktree = planlessWithAgent()
      const entries: TimelineEntry[] = [
        { item: { type: 'assistant_message', text: 'sentinel-assistant' } },
        { item: { type: 'user_message', text: 'sentinel-user' } },
        { item: { type: 'reasoning', text: 'sentinel-reasoning' } },
        {
          item: {
            type: 'tool_call',
            callId: 'sentinel-call',
            name: 'Bash',
            status: 'completed',
            detail: { type: 'shell', command: 'sentinel-shell', output: 'sentinel-output' },
          },
        },
        {
          item: {
            type: 'tool_call',
            callId: 'sentinel-question',
            name: 'AskUserQuestion',
            status: 'completed',
            detail: { type: 'plain_text', label: 'sentinel-question', text: 'sentinel-answer' },
          },
        },
        {
          item: {
            type: 'tool_call',
            callId: 'sentinel-agent',
            name: 'Agent',
            status: 'completed',
            metadata: { note: 'sentinel-meta' },
            detail: {
              type: 'sub_agent',
              subAgentType: 'agentic-team:dev-mid',
              description: 'Keep this title',
              log: 'sentinel-log',
              actions: [{ index: 1, toolName: 'sentinel-tool' }],
            },
          },
        },
      ]
      const reply = await getSnapshot(
        { workspaceId: 'w1' },
        sourceOf({ w1: at(worktree) }),
        timelineAgents([agentWithId('a1', worktree)], entries),
      )
      expect(JSON.stringify(reply)).not.toContain('sentinel')
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          steps: [{ id: 'observed-1', role: 'agentic-team:dev-mid', title: 'Keep this title' }],
        },
      })
    })

    it('failed_refetch_planless', async () => {
      const worktree = planlessWithAgent()
      const agents = timelineAgents([agentWithId('a1', worktree)], new Error('boom /secret/path'))
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      expect(reply).toEqual({
        kind: 'snapshot',
        snapshot: {
          issue: null,
          title: null,
          steps: [],
          currentStepId: null,
          currentAgent: null,
          ci: passingCi,
          unattachedFacts: [],
          omittedUnattachedFacts: 0,
          queue: [],
          omittedRequests: 0,
          pendingTotal: 0,
          requestsUnreadable: false,
          errors: [],
        },
      })
      expect(JSON.stringify(reply)).not.toContain('secret')
    })

    it('no_launch_observed_source', async () => {
      const worktree = planlessWithAgent()
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [
          { item: { type: 'assistant_message', text: 'Working on it' } },
          {
            item: {
              type: 'tool_call',
              callId: 'c1',
              name: 'Bash',
              status: 'completed',
              detail: { type: 'shell', command: 'ls' },
            },
          },
        ],
      )
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          issue: null,
          title: null,
          steps: [],
          currentStepId: null,
          stepSource: 'observed',
          errors: [],
        },
      })
    })

    it('observed_texts_capped_200_code_points', async () => {
      const worktree = planlessWithAgent()
      const longRole = `${'😀'.repeat(250)}`
      const longTitle = 't'.repeat(250)
      const reply = await getSnapshot(
        { workspaceId: 'w1' },
        sourceOf({ w1: at(worktree) }),
        timelineAgents([agentWithId('a1', worktree)], [launch(longRole, longTitle)]),
      )
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      const [step] = reply.snapshot.steps
      expect(Array.from(step?.role ?? '')).toHaveLength(200)
      expect(Array.from(step?.title ?? '')).toHaveLength(200)
      expect(step?.role).toBe('😀'.repeat(200))
      expect(step?.title).toBe('t'.repeat(200))
    })

    it('observed_steps_capped_50', async () => {
      const worktree = planlessWithAgent()
      const entries = Array.from({ length: 51 }, (_, index) =>
        launch('agentic-team:dev-mid', `Launch ${index + 1}`, 'completed'),
      )
      const reply = await getSnapshot(
        { workspaceId: 'w1' },
        sourceOf({ w1: at(worktree) }),
        timelineAgents([agentWithId('a1', worktree)], entries),
      )
      if (reply.kind !== 'snapshot') throw new Error('expected a snapshot')
      const { steps, currentStepId } = reply.snapshot
      expect(steps).toHaveLength(50)
      expect(steps[0]?.id).toBe('observed-2')
      expect(steps[0]?.title).toBe('Launch 2')
      expect(steps.at(-1)?.id).toBe('observed-51')
      expect(steps.at(-1)?.title).toBe('Launch 51')
      expect(currentStepId).toBeNull()
    })

    it('accepted_plan_skips_refetch', async () => {
      const worktree = worktreeWith('planned', planWith('#1', 'todo'))
      const agents = timelineAgents(
        [agentWithId('a1', worktree)],
        [launch('agentic-team:dev-mid', 'Dev lane T1 #1391')],
      )
      const reply = await getSnapshot({ workspaceId: 'w1' }, sourceOf({ w1: at(worktree) }), agents)
      expect(refetched).toEqual([])
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: { issue: '#1', steps: [{ id: 's1', origin: 'planned' }] },
      })
      expect(JSON.stringify(reply)).not.toContain('stepSource')
    })

    it('malformed_entries_no_steps', async () => {
      const worktree = planlessWithAgent()
      const junk = [{}, { item: null }, { item: 'text' }, { item: { type: 'tool_call', detail: null } }] as unknown as TimelineEntry[]
      const reply = await getSnapshot(
        { workspaceId: 'w1' },
        sourceOf({ w1: at(worktree) }),
        timelineAgents([agentWithId('a1', worktree)], junk),
      )
      expect(reply).toMatchObject({
        kind: 'snapshot',
        snapshot: { steps: [], currentStepId: null, stepSource: 'observed', errors: [] },
      })
    })
  })
})
