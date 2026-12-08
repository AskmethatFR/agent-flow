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
})
