import * as fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentSource, WorkspaceSource } from '../snapshot'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAnswerRequest } from './answer-request'

const answeredAt = new Date('2026-12-08T10:00:00.000Z')
const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })
const noAgents: AgentSource = { list: async () => ({ entries: [] }) }

const workspaceOf = (worktreeRoot: unknown): WorkspaceSource => ({
  ref: () => ({ refresh: async () => ({ project: { checkout: { worktreeRoot: worktreeRoot as string } } }) }),
})

const valid = { workspaceId: 'w1', requestId: 'dev-a-1', answer: 'Use option B' }

let root: string
let responses: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'answer-request-')))
  mkdirSync(join(root, '.agent-flow'))
  responses = join(root, '.agent-flow', 'responses.jsonl')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('answerRequest', () => {
  it('appends the answer at the clock time and replies answered', async () => {
    expect(await answerRequest(valid, workspaceOf(root), noAgents)).toEqual({ kind: 'answered' })
    expect(readFileSync(responses, 'utf8')).toBe(
      '{"id":"dev-a-1","at":"2026-12-08T10:00:00.000Z","answer":"Use option B"}\n',
    )
  })

  it('writes through a worktree path that is a link to the real worktree', async () => {
    const link = join(tmpdir(), `answer-request-link-${process.pid}`)
    symlinkSync(root, link)
    try {
      expect(await answerRequest(valid, workspaceOf(link), noAgents)).toEqual({ kind: 'answered' })
      expect(existsSync(responses)).toBe(true)
    } finally {
      rmSync(link)
    }
  })

  it('keeps a multi-line answer on one line', async () => {
    await answerRequest({ ...valid, answer: 'one\ntwo' }, workspaceOf(root), noAgents)
    expect(readFileSync(responses, 'utf8').split('\n')).toHaveLength(2)
  })

  describe('refuses with unknown-worktree and writes nothing', () => {
    const refused = { kind: 'refused', reason: 'unknown-worktree' }

    it.each([
      ['no worktree root', undefined],
      ['a relative worktree root', 'relative/path'],
      ['a worktree root that does not exist', '/nonexistent/worktree'],
    ])('when the workspace has %s', async (_name, worktreeRoot) => {
      expect(await answerRequest(valid, workspaceOf(worktreeRoot), noAgents)).toEqual(refused)
    })

    it('when the workspace lookup fails', async () => {
      const failing: WorkspaceSource = { ref: () => ({ refresh: () => Promise.reject(new Error('host down')) }) }
      expect(await answerRequest(valid, failing, noAgents)).toEqual(refused)
    })

    it('when the host does not know the workspace', async () => {
      const unknown: WorkspaceSource = { ref: () => ({ refresh: async () => null }) }
      expect(await answerRequest(valid, unknown, noAgents)).toEqual(refused)
    })

    afterEach(() => expect(existsSync(responses)).toBe(false))
  })

  describe('refuses with invalid-answer and writes nothing', () => {
    const refused = { kind: 'refused', reason: 'invalid-answer' }

    it.each([
      ['a request without an answer', { workspaceId: 'w1', requestId: 'dev-a-1' }],
      ['an unknown field', { ...valid, extra: 1 }],
      ['an empty workspace id', { ...valid, workspaceId: '' }],
      ['a workspace id over 256 characters', { ...valid, workspaceId: 'w'.repeat(257) }],
      ['an answer that is not text', { ...valid, answer: 4 }],
      ['no object at all', 'answer'],
      ['an id the contract refuses', { ...valid, requestId: 'has space' }],
      ['an empty answer', { ...valid, answer: '' }],
    ])('for %s', async (_name, request) => {
      expect(await answerRequest(request, workspaceOf(root), noAgents)).toEqual(refused)
    })

    afterEach(() => expect(existsSync(responses)).toBe(false))
  })

  it.each([
    ['an empty answer', { ...valid, answer: '' }],
    ['an id with a character outside the pattern', { ...valid, requestId: 'has space' }],
    ['an id of 65 characters', { ...valid, requestId: 'a'.repeat(65) }],
    ['an extra key', { ...valid, extra: 1 }],
    ['a non-string answer', { ...valid, answer: 4 }],
  ])('touches no io and no workspace lookup for %s', async (_name, request) => {
    const touched: string[] = []
    const traced = Object.fromEntries(
      Object.entries(fs).map(([name, fn]) => [
        name,
        typeof fn === 'function'
          ? (...args: unknown[]) => {
              touched.push(name)
              return (fn as (...a: unknown[]) => unknown)(...args)
            }
          : fn,
      ]),
    ) as typeof fs
    const looked: string[] = []
    const workspaces: WorkspaceSource = {
      ref: (id: string) => {
        looked.push(id)
        return { refresh: async () => ({ project: { checkout: { worktreeRoot: root } } }) }
      },
    }

    expect(await createAnswerRequest({ io: traced, now: () => answeredAt })(request, workspaces, noAgents)).toEqual({
      kind: 'refused',
      reason: 'invalid-answer',
    })
    expect(touched).toEqual([])
    expect(looked).toEqual([])
  })

  it('resolves no path when the workspace names no worktree root', async () => {
    const resolved: string[] = []
    const watching = {
      ...fs,
      realpathSync: ((path: string) => void resolved.push(path)) as unknown as typeof fs.realpathSync,
    }

    await createAnswerRequest({ io: watching, now: () => answeredAt })(valid, workspaceOf(undefined), noAgents)

    expect(resolved).toEqual([])
  })

  it('accepts a workspace id of exactly 256 characters', async () => {
    const reply = await answerRequest({ ...valid, workspaceId: 'w'.repeat(256) }, workspaceOf(root), noAgents)
    expect(reply).toEqual({ kind: 'answered' })
  })

  it('refuses with cannot-write, naming no path, when the folder is missing', async () => {
    rmSync(join(root, '.agent-flow'), { recursive: true })

    const reply = await answerRequest(valid, workspaceOf(root), noAgents)

    expect(reply).toEqual({ kind: 'refused', reason: 'cannot-write' })
    expect(JSON.stringify(reply)).not.toContain(root)
  })
})
