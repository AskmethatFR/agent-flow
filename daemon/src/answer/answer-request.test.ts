import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, sep } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { digestOf } from '@agent-flow/core/drift'
import type { WorkspaceSource } from '../snapshot'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { createAnswerRequest } from './answer-request'
import type { AnswerAgents } from './answer-request'

const answeredAt = new Date('2026-12-08T10:00:00.000Z')
const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })
const noAgents: AnswerAgents = {
  list: async () => ({ entries: [] }),
  ref: () => {
    throw new Error('no agent to send to')
  },
}

type Read = ReturnType<ReturnType<AnswerAgents['ref']>['refresh']>

type Sent = { agentId: string; text: string; options: unknown; responses: string }

// The host's own read of an agent just before the send: an idle agent with an empty permission list.
const idleRead = { agent: { id: 'agent-1', status: 'idle', pendingPermissions: [] } }

// An agent on `worktreeRoot`; every send is recorded with responses.jsonl as it is when the send runs.
// The list names the agent only: `read` is what the host's own read of it returns just before the send.
const recordingAgents = (
  worktreeRoot: string,
  agentId: string | undefined,
  sends: Sent[],
  send: () => Promise<void> = async () => {},
  read: () => Read = async () => idleRead,
): AnswerAgents => ({
  list: async () => ({
    entries: [{ agent: { id: agentId, status: 'idle' }, project: { checkout: { worktreeRoot } } }],
  }),
  ref: (id) => ({
    refresh: read,
    send: async (text, options) => {
      sends.push({ agentId: id, text, options, responses: readFileSync(join(worktreeRoot, '.agent-flow', 'responses.jsonl'), 'utf8') })
      await send()
    },
  }),
})

const requestLine = JSON.stringify({
  id: 'dev-a-1',
  at: '2026-12-08T09:45:00.000Z',
  step: 'S1',
  role: 'dev-a',
  type: 'question',
  text: 'Which table holds the orders for the nightly export?',
  blocking: true,
})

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
    expect(await answerRequest(valid, workspaceOf(root), noAgents)).toEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(responses, 'utf8')).toBe(
      '{"id":"dev-a-1","at":"2026-12-08T10:00:00.000Z","answer":"Use option B"}\n',
    )
  })

  it('writes through a worktree path that is a link to the real worktree', async () => {
    const links = mkdtempSync(join(tmpdir(), 'answer-request-link-'))
    const link = join(links, 'worktree')
    symlinkSync(root, link)
    try {
      expect(await answerRequest(valid, workspaceOf(link), noAgents)).toEqual({ kind: 'answered', delivered: false })
      expect(existsSync(responses)).toBe(true)
    } finally {
      rmSync(links, { recursive: true, force: true })
    }
  })

  describe('wakes the agent on the worktree', () => {
    const answerLine = '{"id":"dev-a-1","at":"2026-12-08T10:00:00.000Z","answer":"Use option B"}\n'

    beforeEach(() => {
      writeFileSync(join(root, '.agent-flow', 'requests.jsonl'), `${requestLine}\n`)
    })

    it('sends the fixed steer wake once, after the answer is saved', async () => {
      const sends: Sent[] = []

      const reply = await answerRequest(valid, workspaceOf(root), recordingAgents(root, 'agent-1', sends))

      expect(reply).toEqual({ kind: 'answered', delivered: true })
      expect(sends).toEqual([
        {
          agentId: 'agent-1',
          text: 'agent-flow: a response to request dev-a-1 is available; read it from responses.jsonl',
          options: { activeTurnBehavior: 'steer', messageId: 'dev-a-1' },
          responses: answerLine,
        },
      ])
    })

    it.each([
      ['a pending permission', { pendingPermissions: [{ id: 'permission-1' }] }],
      ['the attention reason permission', { pendingPermissions: [], attentionReason: 'permission' }],
    ])('sends nothing to an agent whose own read has %s, and the answer stays saved', async (_name, held) => {
      const sends: Sent[] = []
      const agents = recordingAgents(root, 'agent-1', sends, undefined, async () => ({ agent: { ...idleRead.agent, ...held } }))

      expect(await answerRequest(valid, workspaceOf(root), agents)).toEqual({ kind: 'answered', delivered: false })
      expect(sends).toEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('sends nothing to an agent the host lists without an id', async () => {
      const sends: Sent[] = []
      expect(await answerRequest(valid, workspaceOf(root), recordingAgents(root, undefined, sends))).toEqual({
        kind: 'answered',
        delivered: false,
      })
      expect(sends).toEqual([])
    })

    // The host value is untrusted: only a non-empty text id reaches agents.ref.
    it.each([
      ['a null id', null],
      ['an empty id', ''],
      ['a numeric id', 7],
    ])('sends nothing to an agent the host lists with %s, and the answer stays saved', async (_name, id) => {
      const sends: Sent[] = []
      const agents = recordingAgents(root, id as unknown as string, sends)

      expect(await answerRequest(valid, workspaceOf(root), agents)).toEqual({ kind: 'answered', delivered: false })
      expect(sends).toEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('sends nothing when requests.jsonl is missing, and the answer stays saved', async () => {
      rmSync(join(root, '.agent-flow', 'requests.jsonl'))
      const sends: Sent[] = []

      expect(await answerRequest(valid, workspaceOf(root), recordingAgents(root, 'agent-1', sends))).toEqual({
        kind: 'answered',
        delivered: false,
      })
      expect(sends).toEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('sends nothing when requests.jsonl is a link to a valid file outside, and the answer stays saved', async () => {
      const outside = realpathSync(mkdtempSync(join(tmpdir(), 'answer-request-outside-')))
      const target = join(outside, 'requests.jsonl')
      writeFileSync(target, `${requestLine}\n`)
      rmSync(join(root, '.agent-flow', 'requests.jsonl'))
      symlinkSync(target, join(root, '.agent-flow', 'requests.jsonl'))
      const sends: Sent[] = []

      try {
        expect(await answerRequest(valid, workspaceOf(root), recordingAgents(root, 'agent-1', sends))).toEqual({
          kind: 'answered',
          delivered: false,
        })
        expect(sends).toEqual([])
        expect(readFileSync(responses, 'utf8')).toBe(answerLine)
      } finally {
        rmSync(outside, { recursive: true, force: true })
      }
    })

    it('sends nothing when requests.jsonl is over the size bound, and the answer stays saved', async () => {
      writeFileSync(join(root, '.agent-flow', 'requests.jsonl'), `${requestLine}\n${' '.repeat(MAX_TEXT_LENGTH)}`)
      const sends: Sent[] = []

      expect(await answerRequest(valid, workspaceOf(root), recordingAgents(root, 'agent-1', sends))).toEqual({
        kind: 'answered',
        delivered: false,
      })
      expect(sends).toEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('replies answered when the send is rejected', async () => {
      const sends: Sent[] = []
      const rejectingSend = recordingAgents(root, 'agent-1', sends, () => Promise.reject(new Error('rejected')))

      expect(await answerRequest(valid, workspaceOf(root), rejectingSend)).toEqual({ kind: 'answered', delivered: true })
      expect(sends).toHaveLength(1)
    })

    // The host's receipt codes are modelled as an Error with a `code` (messaging.md gives the codes, not the shape).
    const coded = (code: string): Error => Object.assign(new Error(`host refused the send: ${code}`), { code })
    const rejecting = (error: unknown) => () => Promise.reject(error)
    const throwing = (error: unknown) => () => {
      throw error
    }

    it.each([
      ['agent_request_key_conflict', rejecting(coded('agent_request_key_conflict')), 'agent_request_key_conflict'],
      ['agent_request_outcome_unknown', rejecting(coded('agent_request_outcome_unknown')), 'agent_request_outcome_unknown'],
      ['any other error', rejecting(new Error('host fell over: sentinel-reason-9d2e')), 'sentinel-reason-9d2e'],
      ['a rejection that is not an Error', rejecting('sentinel-raw-4b1a'), 'sentinel-raw-4b1a'],
      ['a send that throws at once', throwing(new Error('sentinel-sync-77c0')), 'sentinel-sync-77c0'],
    ])('does not retry after %s, keeps the answer and says nothing of it', async (_name, fail, text) => {
      const sends: Sent[] = []
      const agents: AnswerAgents = {
        ...recordingAgents(root, 'agent-1', sends),
        ref: (id) => ({
          refresh: async () => idleRead,
          send: (sentText, options) => {
            sends.push({ agentId: id, text: sentText, options, responses: readFileSync(responses, 'utf8') })
            return fail()
          },
        }),
      }

      const reply = await answerRequest(valid, workspaceOf(root), agents)

      expect(reply).toStrictEqual({ kind: 'answered', delivered: true })
      expect(JSON.stringify(reply)).not.toContain(text)
      expect(sends).toStrictEqual([
        {
          agentId: 'agent-1',
          text: 'agent-flow: a response to request dev-a-1 is available; read it from responses.jsonl',
          options: { activeTurnBehavior: 'steer', messageId: 'dev-a-1' },
          responses: answerLine,
        },
      ])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('replies answered, the answer saved, when the host fails to list its agents', async () => {
      const failing: AnswerAgents = { ...noAgents, list: () => Promise.reject(new Error('host down')) }

      expect(await answerRequest(valid, workspaceOf(root), failing)).toEqual({ kind: 'answered', delivered: false })
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    // The host's refusal is modelled as an Error (no doc gives its shape).
    it.each([
      ['a refusal for lack of permission', () => Promise.reject(new Error('host refused the list: permission denied'))],
      ['a list that throws at once', () => {
        throw new Error('sentinel-list-sync-5a2f')
      }],
      ['a rejection that is not an Error', () => Promise.reject('sentinel-list-raw-8c1d')],
    ])('replies answered, the answer saved, and sends nothing when the listing fails with %s', async (_name, list) => {
      const sends: Sent[] = []
      const failing: AnswerAgents = { ...recordingAgents(root, 'agent-1', sends), list }

      const reply = await answerRequest(valid, workspaceOf(root), failing)

      expect(reply).toStrictEqual({ kind: 'answered', delivered: false })
      expect(sends).toStrictEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it.each([
      ['a null id', null],
      ['an empty id', ''],
      ['a numeric id', 7],
    ])('never calls agents.ref for an agent the host lists with %s, and the answer stays saved', async (_name, id) => {
      const sends: Sent[] = []
      const refs: unknown[] = []
      const agents = recordingAgents(root, id as unknown as string, sends)

      const reply = await answerRequest(valid, workspaceOf(root), {
        ...agents,
        ref: (refId) => {
          refs.push(refId)
          return agents.ref(refId)
        },
      })

      expect(reply).toStrictEqual({ kind: 'answered', delivered: false })
      expect(refs).toStrictEqual([])
      expect(sends).toStrictEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('sends nothing when the host read is of another agent than the one the list named', async () => {
      const sends: Sent[] = []
      const other = async () => ({ agent: { ...idleRead.agent, id: 'agent-2' } })
      const agents = recordingAgents(root, 'agent-1', sends, undefined, other)

      expect(await answerRequest(valid, workspaceOf(root), agents)).toStrictEqual({ kind: 'answered', delivered: false })
      expect(sends).toStrictEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it('replies answered and delivered while the host never settles the send', async () => {
      const sends: Sent[] = []
      const never = recordingAgents(root, 'agent-1', sends, () => new Promise<void>(() => {}))

      expect(await answerRequest(valid, workspaceOf(root), never)).toStrictEqual({ kind: 'answered', delivered: true })
      expect(sends.map(({ agentId }) => agentId)).toStrictEqual(['agent-1'])
    })

    it('sends to the agent the list names, judging the host read of that same agent', async () => {
      const sends: Sent[] = []
      const refs: string[] = []
      const agents = recordingAgents(root, 'agent-1', sends)

      const reply = await answerRequest(valid, workspaceOf(root), {
        ...agents,
        ref: (id) => {
          refs.push(id)
          return agents.ref(id)
        },
      })

      expect(reply).toStrictEqual({ kind: 'answered', delivered: true })
      expect(refs).toStrictEqual(['agent-1', 'agent-1'])
      expect(sends.map(({ agentId }) => agentId)).toStrictEqual(['agent-1'])
    })

    it.each([
      ['an archivedAt instant', { archivedAt: '2026-12-08T08:00:00.000Z' }],
      ['the status closed', { status: 'closed' }],
      ['no permission list', { pendingPermissions: undefined }],
      ['a null permission list', { pendingPermissions: null }],
    ])('sends nothing to an agent whose own read has %s, and the answer stays saved', async (_name, held) => {
      const sends: Sent[] = []
      const agents = recordingAgents(root, 'agent-1', sends, undefined, async () => ({ agent: { ...idleRead.agent, ...held } }))

      expect(await answerRequest(valid, workspaceOf(root), agents)).toStrictEqual({ kind: 'answered', delivered: false })
      expect(sends).toStrictEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    it.each([
      ['a read that fails with a host error', () => Promise.reject(new Error('sentinel-read-1c9e'))],
      ['a read that throws at once', () => {
        throw new Error('sentinel-read-sync-6d2b')
      }],
      ['a read that finds no agent', async () => null],
      ['a read with no agent in it', async () => ({ agent: null })],
    ])('sends nothing when the host has %s, and the answer stays saved', async (_name, read) => {
      const sends: Sent[] = []
      const agents = recordingAgents(root, 'agent-1', sends, undefined, read)

      const reply = await answerRequest(valid, workspaceOf(root), agents)

      expect(reply).toStrictEqual({ kind: 'answered', delivered: false })
      expect(sends).toStrictEqual([])
      expect(readFileSync(responses, 'utf8')).toBe(answerLine)
    })

    // The two host reads the reply waits on are bounded: past the bound a read counts as failed, and its late
    // outcome is dropped. The send is not one of them: it is never awaited.
    describe('bounds each host read the reply waits on', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      })

      afterEach(() => {
        vi.useRealTimers()
      })

      const listed = () => ({
        entries: [{ agent: { id: 'agent-1', status: 'idle' }, project: { checkout: { worktreeRoot: root } } }],
      })

      // The agents whose `read` is the given promise, and what that read returns when it settles.
      const hostReads = {
        'the agent listing': {
          agents: (sends: Sent[], read: () => Promise<unknown>): AnswerAgents => ({
            ...recordingAgents(root, 'agent-1', sends),
            list: read as AnswerAgents['list'],
          }),
          value: listed,
        },
        'its own read of the agent': {
          agents: (sends: Sent[], read: () => Promise<unknown>): AnswerAgents =>
            recordingAgents(root, 'agent-1', sends, undefined, read as () => Read),
          value: () => idleRead,
        },
      }

      it.each([
        ['the agent listing', 'result'],
        ['the agent listing', 'rejection'],
        ['its own read of the agent', 'result'],
        ['its own read of the agent', 'rejection'],
      ] as const)('replies answered and not delivered once %s passes the bound, and its late %s sends nothing', async (name, late) => {
        const sends: Sent[] = []
        const settle: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
          resolve: () => {},
          reject: () => {},
        }
        const held = new Promise<unknown>((resolve, reject) => Object.assign(settle, { resolve, reject }))
        const unhandled: unknown[] = []
        const onUnhandled = (reason: unknown): void => void unhandled.push(reason)
        process.on('unhandledRejection', onUnhandled)
        let reply: unknown
        const bounded = createAnswerRequest({ io: fs, now: () => answeredAt, hostReadTimeoutMs: 50 })

        void bounded(valid, workspaceOf(root), hostReads[name].agents(sends, () => held)).then((settled) => {
          reply = settled
        })
        await vi.advanceTimersByTimeAsync(50)
        const replyAtBound = reply
        if (late === 'result') settle.resolve(hostReads[name].value())
        else settle.reject(new Error('sentinel-late-3f8a'))
        await new Promise((resolve) => setImmediate(resolve))
        process.off('unhandledRejection', onUnhandled)

        expect(replyAtBound).toStrictEqual({ kind: 'answered', delivered: false })
        expect(reply).toStrictEqual({ kind: 'answered', delivered: false })
        expect(sends).toStrictEqual([])
        expect(unhandled).toStrictEqual([])
        expect(readFileSync(responses, 'utf8')).toBe(answerLine)
      })

      // The default bound is 10 s: a read that settles just inside it is waited for, one just past it is not.
      it.each([
        ['the agent listing', 9_999, { kind: 'answered', delivered: true }, 1],
        ['the agent listing', 10_001, { kind: 'answered', delivered: false }, 0],
        ['its own read of the agent', 9_999, { kind: 'answered', delivered: true }, 1],
        ['its own read of the agent', 10_001, { kind: 'answered', delivered: false }, 0],
      ] as const)('under the default bound, when %s settles after %i ms, replies %o', async (name, after, expected, sent) => {
        const sends: Sent[] = []
        const slow = () => new Promise<unknown>((resolve) => setTimeout(() => resolve(hostReads[name].value()), after))
        let reply: unknown

        void answerRequest(valid, workspaceOf(root), hostReads[name].agents(sends, slow)).then((settled) => {
          reply = settled
        })
        await vi.advanceTimersByTimeAsync(10_001)

        expect(reply).toStrictEqual(expected)
        expect(sends).toHaveLength(sent)
      })

      it('leaves no timer behind when both host reads settle in time', async () => {
        const sends: Sent[] = []

        const reply = await answerRequest(valid, workspaceOf(root), recordingAgents(root, 'agent-1', sends))

        expect(reply).toStrictEqual({ kind: 'answered', delivered: true })
        expect(vi.getTimerCount()).toBe(0)
      })

      // The workspace lookup runs before the answer is saved: past the bound it is an unknown worktree.
      const lookupOf = (read: () => Promise<unknown>): WorkspaceSource => ({
        ref: () => ({ refresh: read as ReturnType<WorkspaceSource['ref']>['refresh'] }),
      })
      const workspaceRead = () => ({ project: { checkout: { worktreeRoot: root } } })

      it.each(['result', 'rejection'] as const)(
        'refuses unknown-worktree, writes nothing and sends nothing once the workspace lookup passes the bound, and its late %s changes nothing',
        async (late) => {
          const sends: Sent[] = []
          const settle: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
            resolve: () => {},
            reject: () => {},
          }
          const held = new Promise<unknown>((resolve, reject) => Object.assign(settle, { resolve, reject }))
          const unhandled: unknown[] = []
          const onUnhandled = (reason: unknown): void => void unhandled.push(reason)
          process.on('unhandledRejection', onUnhandled)
          let reply: unknown
          const bounded = createAnswerRequest({ io: fs, now: () => answeredAt, hostReadTimeoutMs: 50 })

          void bounded(valid, lookupOf(() => held), recordingAgents(root, 'agent-1', sends)).then((settled) => {
            reply = settled
          })
          await vi.advanceTimersByTimeAsync(50)
          const replyAtBound = reply
          if (late === 'result') settle.resolve(workspaceRead())
          else settle.reject(new Error('sentinel-late-lookup-2e7c'))
          await new Promise((resolve) => setImmediate(resolve))
          process.off('unhandledRejection', onUnhandled)

          expect(replyAtBound).toStrictEqual({ kind: 'refused', reason: 'unknown-worktree' })
          expect(reply).toStrictEqual({ kind: 'refused', reason: 'unknown-worktree' })
          expect(sends).toStrictEqual([])
          expect(unhandled).toStrictEqual([])
          expect(existsSync(responses)).toBe(false)
        },
      )

      it.each([
        [9_999, { kind: 'answered', delivered: true }, true],
        [10_001, { kind: 'refused', reason: 'unknown-worktree' }, false],
      ] as const)('under the default bound, when the workspace lookup settles after %i ms, replies %o', async (after, expected, saved) => {
        const sends: Sent[] = []
        const slow = () => new Promise<unknown>((resolve) => setTimeout(() => resolve(workspaceRead()), after))
        let reply: unknown

        void answerRequest(valid, lookupOf(slow), recordingAgents(root, 'agent-1', sends)).then((settled) => {
          reply = settled
        })
        await vi.advanceTimersByTimeAsync(10_001)

        expect(reply).toStrictEqual(expected)
        expect(existsSync(responses)).toBe(saved)
      })
    })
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
      ['an empty workspace id', { ...valid, workspaceId: '' }],
      ['a workspace id over 256 characters', { ...valid, workspaceId: 'w'.repeat(257) }],
      ['no object at all', 'answer'],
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
    ['a line feed inside the answer', { ...valid, answer: 'one\ntwo' }],
    ['a carriage return inside the answer', { ...valid, answer: 'one\rtwo' }],
    ['a line feed at the end of the answer', { ...valid, answer: 'Use option B\n' }],
    ['only spaces', { ...valid, answer: '   ' }],
    ['only a tab', { ...valid, answer: '\t' }],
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
    ) as unknown as typeof fs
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

  it('accepts an answer of exactly 64 KiB', async () => {
    const answer = 'x'.repeat(64 * 1024)

    expect(await answerRequest({ ...valid, answer }, workspaceOf(root), noAgents)).toEqual({
      kind: 'answered',
      delivered: false,
    })
    expect(readFileSync(responses, 'utf8')).toBe(`${JSON.stringify({ id: 'dev-a-1', at: answeredAt.toISOString(), answer })}\n`)
  })

  it('accepts an answer of exactly 64 KiB characters of two bytes each', async () => {
    const answer = 'é'.repeat(64 * 1024)

    expect(await answerRequest({ ...valid, answer }, workspaceOf(root), noAgents)).toEqual({
      kind: 'answered',
      delivered: false,
    })
    expect(readFileSync(responses, 'utf8')).toBe(`${JSON.stringify({ id: 'dev-a-1', at: answeredAt.toISOString(), answer })}\n`)
  })

  // Only a line feed, a carriage return or an answer without a visible character is refused: the rest is kept as sent.
  it.each([
    ['a tab inside the answer', 'one\ttwo'],
    ['a line separator inside the answer', 'one\u2028two'],
    ['a paragraph separator inside the answer', 'one\u2029two'],
    ['spaces around the answer', '  Use option B  '],
    ['a tab around the answer', '\tUse option B\t'],
  ])('saves %s exactly as sent', async (_name, answer) => {
    expect(await answerRequest({ ...valid, answer }, workspaceOf(root), noAgents)).toEqual({
      kind: 'answered',
      delivered: false,
    })
    expect(readFileSync(responses, 'utf8')).toBe(`${JSON.stringify({ id: 'dev-a-1', at: answeredAt.toISOString(), answer })}\n`)
  })

  // The bounds are checked on the input, before the clock is read and the line is built.
  it.each([
    ['an answer one character over 64 KiB', { ...valid, answer: 'x'.repeat(64 * 1024 + 1) }],
    ['an id of 65 characters', { ...valid, requestId: 'a'.repeat(65) }],
  ])('refuses %s with invalid-answer before the clock is read', async (_name, request) => {
    let clockReads = 0
    const clocked = createAnswerRequest({
      io: fs,
      now: () => {
        clockReads += 1
        return answeredAt
      },
    })

    expect(await clocked(request, workspaceOf(root), noAgents)).toEqual({ kind: 'refused', reason: 'invalid-answer' })
    expect(clockReads).toBe(0)
    expect(existsSync(responses)).toBe(false)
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
    expect(reply).toEqual({ kind: 'answered', delivered: false })
  })

  it('refuses already-answered, writes nothing and sends nothing, when a valid line already answers the id', async () => {
    writeFileSync(join(root, '.agent-flow', 'requests.jsonl'), `${requestLine}\n`)
    const earlier = '{"id":"dev-a-1","at":"2026-12-08T09:30:00.000Z","answer":"Use option A"}\n'
    writeFileSync(responses, earlier)
    const sends: Sent[] = []

    const reply = await answerRequest(valid, workspaceOf(root), recordingAgents(root, 'agent-1', sends))

    expect(reply).toStrictEqual({ kind: 'refused', reason: 'already-answered' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
    expect(sends).toStrictEqual([])
  })

  it.each([
    ['only another id', '{"id":"dev-b-1","at":"2026-12-08T09:30:00.000Z","answer":"Keep it"}\n'],
    ['the id on a line that fails the contract', '{"id":"dev-a-1","at":"2026-12-08T09:30:00.000Z","answer":""}\n'],
  ])('saves the answer when responses.jsonl holds %s', async (_name, earlier) => {
    writeFileSync(responses, earlier)

    expect(await answerRequest(valid, workspaceOf(root), noAgents)).toStrictEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(responses, 'utf8')).toBe(
      `${earlier}{"id":"dev-a-1","at":"2026-12-08T10:00:00.000Z","answer":"Use option B"}\n`,
    )
  })

  // An unreadable file is never taken as "not answered yet", even when the writer could still open it.
  it('refuses with cannot-write and writes nothing when responses.jsonl cannot be read', async () => {
    writeFileSync(responses, '')
    const readOnly = (flags: unknown): boolean => ((flags as number) & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) === 0
    const unreadable = {
      ...fs,
      openSync: ((path: string, flags: unknown, mode?: number) => {
        if (path === responses && readOnly(flags)) throw Object.assign(new Error('denied'), { code: 'EACCES' })
        return fs.openSync(path, flags as number, mode)
      }) as typeof fs.openSync,
    }

    const reply = await createAnswerRequest({ io: unreadable, now: () => answeredAt })(valid, workspaceOf(root), noAgents)

    expect(reply).toStrictEqual({ kind: 'refused', reason: 'cannot-write' })
    expect(readFileSync(responses, 'utf8')).toBe('')
  })

  it('refuses with cannot-write, naming no path, when the folder is missing', async () => {
    rmSync(join(root, '.agent-flow'), { recursive: true })

    const reply = await answerRequest(valid, workspaceOf(root), noAgents)

    expect(reply).toEqual({ kind: 'refused', reason: 'cannot-write' })
    expect(JSON.stringify(reply)).not.toContain(root)
  })
})

// drift-approval.md: a drift item is answered once the daemon's answer record, outside the worktree, holds its id.
describe('answerRequest for a drift item', () => {
  // The id of the item the worktree lists: its plan holds the proposed step s3.
  const driftId = `drift:added_step:${digestOf('s3')}`
  const proposed = (id: string, title: string) => ({ id, title, role: 'dev-a', status: 'todo', origin: 'proposed', startedAt: null, endedAt: null })
  const planWith = (...steps: unknown[]): string => JSON.stringify({ issue: '#219', title: 'Drift approval', steps })
  const drift = { workspaceId: 'w1', requestId: driftId, answer: 'Approve' }
  const lineOf = (answer: string): string => `${JSON.stringify({ id: driftId, at: answeredAt.toISOString(), answer })}\n`
  const segments = ['.local', 'state', 'agent-flow', 'worktrees']

  // The home of the daemon: a folder of its own, never the real home nor inside the worktree.
  let home: string
  const stateFolder = (): string =>
    join(home, ...segments, createHash('sha256').update(root).digest('hex'))
  const recordPath = (): string => join(stateFolder(), 'answers.jsonl')
  type Deps = { home?: string; io?: typeof fs; env?: Record<string, string> }
  const answerWith = (request: unknown, deps: Deps = { home }) =>
    createAnswerRequest({ io: fs, now: () => answeredAt, ...deps })(request, workspaceOf(root), noAgents)

  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'answer-home-')))
    writeFileSync(join(root, '.agent-flow', 'plan.json'), planWith(proposed('s3', 'Refactor the logger')))
  })

  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
  })

  it('appends the answer to responses.jsonl, then to the answer record in a host state folder it creates 0700', async () => {
    expect(await answerWith(drift)).toStrictEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(responses, 'utf8')).toBe(lineOf('Approve'))
    expect(existsSync(recordPath()) && readFileSync(recordPath(), 'utf8')).toBe(lineOf('Approve'))
    const created = [...segments, basename(stateFolder())].map((_, index, all) => join(home, ...all.slice(0, index + 1)))
    expect(created.map((folder) => statSync(folder).mode & 0o777)).toStrictEqual(created.map(() => 0o700))
  })

  it('records the answer when responses.jsonl already holds a line with its id', async () => {
    writeFileSync(responses, lineOf('Approve'))
    expect(await answerWith({ ...drift, answer: 'Reject' })).toStrictEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(responses, 'utf8')).toBe(`${lineOf('Approve')}${lineOf('Reject')}`)
    expect(existsSync(recordPath()) && readFileSync(recordPath(), 'utf8')).toBe(lineOf('Reject'))
  })

  it('refuses already-answered and writes nothing when the answer record holds the id', async () => {
    mkdirSync(stateFolder(), { recursive: true })
    writeFileSync(recordPath(), lineOf('Approve'))
    expect(await answerWith({ ...drift, answer: 'Reject' })).toStrictEqual({ kind: 'refused', reason: 'already-answered' })
    expect(existsSync(responses)).toBe(false)
    expect(readFileSync(recordPath(), 'utf8')).toBe(lineOf('Approve'))
  })

  it('takes one of two answers sent at the same moment and refuses the other already-answered', async () => {
    const replies = await Promise.all([answerWith(drift), answerWith({ ...drift, answer: 'Reject' })])
    expect(replies).toStrictEqual([
      { kind: 'answered', delivered: false },
      { kind: 'refused', reason: 'already-answered' },
    ])
    expect(readFileSync(recordPath(), 'utf8')).toBe(lineOf('Approve'))
  })

  // The record's bound of a separator and a line feed is the record's only: responses.jsonl keeps the append's own bound.
  it('fills responses.jsonl with the answer to a request up to its last byte', async () => {
    const requestLine = `${JSON.stringify({ id: 'dev-a-1', at: answeredAt.toISOString(), answer: 'Use option B' })}\n`
    writeFileSync(responses, Buffer.alloc(MAX_TEXT_LENGTH - Buffer.byteLength(requestLine), 0x0a))
    expect(await answerWith(valid)).toStrictEqual({ kind: 'answered', delivered: false })
    expect(statSync(responses).size).toBe(MAX_TEXT_LENGTH)
  })

  // The #219 security review: a drift answer keeps its record line far below a fiftieth of MAX_TEXT_LENGTH.
  it('records a drift answer of 1024 characters', async () => {
    expect(await answerWith({ ...drift, answer: 'x'.repeat(1024) })).toStrictEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(recordPath(), 'utf8')).toBe(lineOf('x'.repeat(1024)))
  })

  it('refuses invalid-answer and writes nothing for a drift answer of 1025 characters', async () => {
    expect(await answerWith({ ...drift, answer: 'x'.repeat(1025) })).toStrictEqual({ kind: 'refused', reason: 'invalid-answer' })
    expect(existsSync(responses)).toBe(false)
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  // The #219 security review: an answer names only an item the worktree lists now.
  it('refuses invalid-answer and writes nothing when the worktree lists no drift item with the id', async () => {
    const unlisted = { ...drift, requestId: `drift:added_step:${digestOf('s4')}` }
    expect(await answerWith(unlisted)).toStrictEqual({ kind: 'refused', reason: 'invalid-answer' })
    expect(existsSync(responses)).toBe(false)
    expect(existsSync(recordPath())).toBe(false)
  })

  // out-of-scope S8: the recorded scope is in host state; the worktree's scope.json differs from it by a hand edit.
  describe('for the tamper item of scope.json', () => {
    const recordedText = `${JSON.stringify({ issue: '#225', paths: ['core/src/drift/**'] }, null, 2)}\n`
    const editedText = `${JSON.stringify({ issue: '#225', paths: ['core/src/drift/**', 'daemon/**'] }, null, 2)}\n`
    const tamperId = `drift:scope_tamper:${digestOf(`scope.json ${digestOf(editedText)}`)}`
    const acknowledge = { workspaceId: 'w1', requestId: tamperId, answer: 'Acknowledge' }

    beforeEach(() => {
      const run = { at: '2026-12-10T09:00:00.000Z', invoker: 'pm', base: 'a'.repeat(40), target: 'origin/main', scope: recordedText }
      mkdirSync(stateFolder(), { recursive: true })
      writeFileSync(join(stateFolder(), 'scope-runs.jsonl'), `${JSON.stringify(run)}\n`)
      writeFileSync(join(root, '.agent-flow', 'scope.json'), editedText)
    })

    it('records the answer to the tamper item the worktree lists', async () => {
      expect(await answerWith(acknowledge)).toStrictEqual({ kind: 'answered', delivered: false })
      expect(readFileSync(recordPath(), 'utf8')).toContain(tamperId)
    })

    it('refuses invalid-answer and writes nothing once scope.json equals the recorded scope', async () => {
      writeFileSync(join(root, '.agent-flow', 'scope.json'), recordedText)
      expect(await answerWith(acknowledge)).toStrictEqual({ kind: 'refused', reason: 'invalid-answer' })
      expect(existsSync(responses)).toBe(false)
      expect(existsSync(recordPath())).toBe(false)
    })
  })

  // S12 (#231): the lost_base item lists the one id of the recorded base; the RPC accepts that id and no other.
  describe('for the lost_base item of the recorded base', () => {
    const recordedBase = 'a'.repeat(40)
    const lostBaseId = (base: string): string => `drift:lost_base:${digestOf(`base ${base}`)}`

    beforeEach(() => {
      const scope = `${JSON.stringify({ issue: '#231', paths: ['core/src/drift/**'] }, null, 2)}\n`
      const run = { at: '2026-12-10T09:00:00.000Z', invoker: 'pm', base: recordedBase, target: 'origin/main', scope }
      mkdirSync(stateFolder(), { recursive: true })
      writeFileSync(join(stateFolder(), 'scope-runs.jsonl'), `${JSON.stringify(run)}\n`)
    })

    it('records the Acknowledge of the id of the recorded base', async () => {
      const acknowledge = { workspaceId: 'w1', requestId: lostBaseId(recordedBase), answer: 'Acknowledge' }
      expect(await answerWith(acknowledge)).toStrictEqual({ kind: 'answered', delivered: false })
      expect(readFileSync(recordPath(), 'utf8')).toContain(lostBaseId(recordedBase))
    })

    it('refuses invalid-answer and writes nothing for a lost_base id of another base', async () => {
      const forged = { workspaceId: 'w1', requestId: lostBaseId('b'.repeat(40)), answer: 'Acknowledge' }
      expect(await answerWith(forged)).toStrictEqual({ kind: 'refused', reason: 'invalid-answer' })
      expect(existsSync(responses)).toBe(false)
      expect(existsSync(recordPath())).toBe(false)
    })
  })

  // S13 (#228): an out_of_scope id names the item driftOf computes for a path git listed; the answer accepts it
  // by shape alone, whether or not the plan lists anything of it.
  const pathDigest = digestOf('daemon/src/main.ts')
  const outOfScope = (digest: string) => ({ ...drift, requestId: `drift:out_of_scope:${digest}` })
  const outOfScopeLine = (answer: string): string =>
    `${JSON.stringify({ id: `drift:out_of_scope:${pathDigest}`, at: answeredAt.toISOString(), answer })}\n`

  it('records the answer to a well-formed out_of_scope id the plan lists nothing of', async () => {
    expect(await answerWith(outOfScope(pathDigest))).toStrictEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(responses, 'utf8')).toBe(outOfScopeLine('Approve'))
    expect(existsSync(recordPath()) && readFileSync(recordPath(), 'utf8')).toBe(outOfScopeLine('Approve'))
  })

  it.each([
    ['31 hex characters', 'a'.repeat(31)],
    ['33 hex characters', 'a'.repeat(33)],
    ['an uppercase hex character', 'A'.repeat(32)],
    ['a trailing byte', `${'a'.repeat(32)}b`],
    ['an empty digest', ''],
  ])('refuses invalid-answer and writes nothing for an out_of_scope id with %s', async (_name, digest) => {
    expect(await answerWith(outOfScope(digest))).toStrictEqual({ kind: 'refused', reason: 'invalid-answer' })
    expect(existsSync(responses)).toBe(false)
    expect(existsSync(recordPath())).toBe(false)
  })

  it('refuses already-answered and writes nothing when the answer record holds an out_of_scope id', async () => {
    expect(await answerWith(outOfScope(pathDigest))).toStrictEqual({ kind: 'answered', delivered: false })
    expect(await answerWith({ ...outOfScope(pathDigest), answer: 'Reject' })).toStrictEqual({
      kind: 'refused',
      reason: 'already-answered',
    })
    expect(readFileSync(responses, 'utf8')).toBe(outOfScopeLine('Approve'))
    expect(readFileSync(recordPath(), 'utf8')).toBe(outOfScopeLine('Approve'))
  })

  describe("with the operator's standard steps file", () => {
    const env = (): Record<string, string> => ({ XDG_CONFIG_HOME: join(home, 'config') })

    beforeEach(() => {
      mkdirSync(join(home, 'config', 'agent-flow'), { recursive: true })
      writeFileSync(join(home, 'config', 'agent-flow', 'standard-steps.json'), '{"titles":["Review"]}')
      writeFileSync(
        join(root, '.agent-flow', 'plan.json'),
        planWith(proposed('s3', 'Refactor the logger'), proposed('s4', 'Review')),
      )
    })

    it('records the answer to a proposed step whose title the file does not hold', async () => {
      expect(await answerWith(drift, { home, env: env() })).toStrictEqual({ kind: 'answered', delivered: false })
    })

    it('refuses invalid-answer and writes nothing for a proposed step whose title the file holds', async () => {
      const standard = { ...drift, requestId: `drift:added_step:${digestOf('s4')}` }
      expect(await answerWith(standard, { home, env: env() })).toStrictEqual({ kind: 'refused', reason: 'invalid-answer' })
      expect(existsSync(responses)).toBe(false)
      expect(existsSync(recordPath())).toBe(false)
    })
  })

  it('writes no answer record for the answer to a request', async () => {
    expect(await answerWith(valid)).toStrictEqual({ kind: 'answered', delivered: false })
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  // The bytes of the answer line without its line feed.
  const lineBytes = (): number => Buffer.byteLength(lineOf('Approve')) - 1

  // A record of `size` bytes, all line feeds: the record ends with one, so the append adds the line and its line feed.
  const recordOfSize = (size: number): void => {
    mkdirSync(stateFolder(), { recursive: true })
    writeFileSync(recordPath(), Buffer.alloc(size, 0x0a))
  }

  it('records the answer when the record takes it within the bound of the line, a separator and a line feed', async () => {
    recordOfSize(MAX_TEXT_LENGTH - lineBytes() - 2)
    expect(await answerWith(drift)).toStrictEqual({ kind: 'answered', delivered: false })
    expect(statSync(recordPath()).size).toBe(MAX_TEXT_LENGTH - 1)
  })

  const unwritable: Record<string, () => Deps> = {
    'no home is given': () => ({}),
    'the home is relative': () => ({ home: 'home' }),
    'the home is inside the worktree': () => {
      mkdirSync(join(root, 'home'))
      return { home: join(root, 'home') }
    },
    'the home does not exist': () => ({ home: join(home, 'absent') }),
    'the answer record cannot take the line, a separator and a line feed': () => {
      recordOfSize(MAX_TEXT_LENGTH - lineBytes() - 1)
      return { home }
    },
    '.local is a link to a folder elsewhere': () => {
      mkdirSync(join(home, 'elsewhere'))
      symlinkSync(join(home, 'elsewhere'), join(home, '.local'))
      return { home }
    },
    'a folder of the chain cannot be created': () => ({
      home,
      io: {
        ...fs,
        mkdirSync: ((path: fs.PathLike, options?: fs.MakeDirectoryOptions) => {
          if (String(path).endsWith(`${sep}state`)) throw Object.assign(new Error('denied'), { code: 'EACCES' })
          return fs.mkdirSync(path, options)
        }) as typeof fs.mkdirSync,
      },
    }),
    'the answer record is a link': () => {
      mkdirSync(stateFolder(), { recursive: true })
      writeFileSync(join(home, 'elsewhere.jsonl'), '')
      symlinkSync(join(home, 'elsewhere.jsonl'), recordPath())
      return { home }
    },
    'the answer record is a folder': () => {
      mkdirSync(recordPath(), { recursive: true })
      return { home }
    },
  }

  it.each(Object.keys(unwritable))('refuses cannot-write and writes nothing when %s', async (state) => {
    const deps = (unwritable[state] as () => Deps)()
    // The record as the row left it: empty for a linked record's target, none for the rows with no file.
    const target = (): string =>
      existsSync(recordPath()) && statSync(recordPath()).isFile() ? readFileSync(recordPath(), 'utf8') : ''
    const before = target()
    expect(await answerWith(drift, deps)).toStrictEqual({ kind: 'refused', reason: 'cannot-write' })
    expect(existsSync(responses)).toBe(false)
    // No folder is made through a link, nor inside the worktree.
    expect(existsSync(join(home, 'elsewhere', 'state'))).toBe(false)
    expect(existsSync(join(root, 'home', '.local'))).toBe(false)
    expect(target()).toBe(before)
  })

  // The worktree line is written first; only an I/O error on the record's own write is left after it. The item
  // then stays listed, for a retry.
  const unrecordable: Record<string, () => Deps> = {
    'the write of the answer record fails': () => {
      let recordFd: number | undefined
      return {
        home,
        io: {
          ...fs,
          openSync: ((path: fs.PathLike, ...rest: unknown[]) => {
            const fd = (fs.openSync as (p: fs.PathLike, ...r: unknown[]) => number)(path, ...rest)
            if (String(path).endsWith('answers.jsonl')) recordFd = fd
            return fd
          }) as typeof fs.openSync,
          writeSync: ((fd: number, ...rest: unknown[]) => {
            if (fd === recordFd) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
            return (fs.writeSync as (f: number, ...r: unknown[]) => number)(fd, ...rest)
          }) as typeof fs.writeSync,
        },
      }
    },
  }

  it.each(Object.keys(unrecordable))(
    'refuses cannot-write when %s, the line written to responses.jsonl left in place',
    async (state) => {
      const deps = (unrecordable[state] as () => Deps)()
      expect(await answerWith(drift, deps)).toStrictEqual({ kind: 'refused', reason: 'cannot-write' })
      expect(readFileSync(responses, 'utf8')).toBe(lineOf('Approve'))
      expect(existsSync(join(home, 'absent'))).toBe(false)
    },
  )
})
