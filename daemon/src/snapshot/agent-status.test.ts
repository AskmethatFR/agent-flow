import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { agentOnWorktree } from './agent-status'
import type { AgentEntry, AgentListOptions, AgentSource } from './agent-status'

const entryOn = (id: string, worktreeRoot: string): AgentEntry => ({
  agent: { id, status: 'idle' },
  project: { checkout: { worktreeRoot } },
})

// Lists what it holds, in that order, and records the options it was asked with.
const hostListing = (entries: AgentEntry[], asked: AgentListOptions[] = []): AgentSource => ({
  list: async (options) => {
    asked.push(options)
    return { entries }
  },
})

let root: string
let worktree: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-status-')))
  worktree = join(root, 'agent-flow-t3-2')
  mkdirSync(worktree)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('agentOnWorktree', () => {
  it('asks the host for the agents by updated_at descending, 100 at most', async () => {
    const asked: AgentListOptions[] = []

    await agentOnWorktree(hostListing([], asked), fs, worktree)

    expect(asked).toEqual([{ sort: [{ key: 'updated_at', direction: 'desc' }], page: { limit: 100 } }])
  })

  it('takes the first agent of the worktree in the order the host returned, skipping other worktrees', async () => {
    const elsewhere = join(root, 'elsewhere')
    mkdirSync(elsewhere)
    const entries = [entryOn('far', elsewhere), entryOn('newest', worktree), entryOn('older', worktree)]

    expect((await agentOnWorktree(hostListing(entries), fs, worktree))?.id).toBe('newest')
  })

  it('matches an agent whose worktree root is a link to the answered worktree', async () => {
    const link = join(root, 'link-to-worktree')
    symlinkSync(worktree, link)

    expect((await agentOnWorktree(hostListing([entryOn('linked', link)]), fs, worktree))?.id).toBe('linked')
  })

  it('does not match a worktree whose path merely starts with the answered one', async () => {
    const sibling = join(root, 'agent-flow-t3-26')
    mkdirSync(sibling)

    expect(await agentOnWorktree(hostListing([entryOn('sibling', sibling)]), fs, worktree)).toBeUndefined()
  })

  // The host may return more than the page it was asked for: past the limit no entry is resolved, none is taken.
  it.each([
    ['at the limit', 100, 'match'],
    ['one past the limit', 101, undefined],
  ])('examines at most 100 entries of a longer list, the agent of the worktree %s giving %s', async (_name, position, id) => {
    const elsewhere = join(root, 'elsewhere')
    mkdirSync(elsewhere)
    const entries = Array.from({ length: position - 1 }, (_, index) => entryOn(`far-${index}`, elsewhere))
    entries.push(entryOn('match', worktree), ...Array.from({ length: 5 }, (_, index) => entryOn(`late-${index}`, elsewhere)))
    let resolved = 0
    const counting = {
      ...fs,
      realpathSync: ((path: string) => {
        resolved += 1
        return fs.realpathSync(path)
      }) as typeof fs.realpathSync,
    }

    const agent = await agentOnWorktree(hostListing(entries), counting, worktree)

    expect(agent?.id).toBe(id)
    expect(resolved).toBe(100)
  })
})
