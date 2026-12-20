import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateResponses } from '@agent-flow/core/contracts'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import { readSnapshotFiles } from '@agent-flow/daemon/snapshot'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLocalWorktreeSource } from '../active-issues/source'
import type { LocalWorktreeDescriptor } from '../active-issues/worktrees'
import { createAnswerRequest } from './answer-request'
import { createLocalOperatorGate } from './operator-gate'
import type { LocalOperatorGate } from './operator-gate'

const answeredAt = new Date('2026-12-01T10:00:00.000Z')
const projectId = 'project-current'
const valid = { workspaceId: 'w-active', requestId: 'r-1', answer: 'Use Postgres' }
const earlier = `${[
  JSON.stringify({ id: 'r-earlier-1', at: '2026-12-01T09:00:00.000Z', answer: 'First answer' }),
  JSON.stringify({ id: 'r-earlier-2', at: '2026-12-01T09:30:00.000Z', answer: 'Second answer' }),
].join('\n')}\n`

let root: string
let active: string
let responses: string
let source: ReturnType<typeof createLocalWorktreeSource>

const descriptorOf = (id: string, worktreeRoot: string): LocalWorktreeDescriptor => ({
  id,
  projectId,
  status: 'running',
  worktreeRoot,
})

const worktreeOf = (name: string): string => {
  const worktree = join(root, name)
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  return worktree
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'local-answer-request-')))
  const current = worktreeOf('current')
  active = worktreeOf('active')
  responses = join(active, '.agent-flow', 'responses.jsonl')
  const requestLine = JSON.stringify({
    id: 'r-1',
    at: '2026-12-01T09:45:00.000Z',
    step: 's1',
    role: 'dev-a',
    type: 'question',
    text: 'Which database?',
    blocking: true,
  })
  writeFileSync(join(active, '.agent-flow', 'requests.jsonl'), `${requestLine}\n`)
  source = createLocalWorktreeSource(descriptorOf('w-current', current), [
    descriptorOf('w-active', active),
  ])
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('standalone answer request', () => {
  it('authenticated_answer_is_appended_after_existing_lines_with_saved_confirmation', async () => {
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest(valid, source, createLocalOperatorGate(true))

    expect(reply).toEqual({ kind: 'answered', delivered: false })
    const contents = readFileSync(responses, 'utf8')
    expect(contents).toBe(
      `${earlier}${JSON.stringify({ id: 'r-1', at: answeredAt.toISOString(), answer: 'Use Postgres' })}\n`,
    )
    expect(validateResponses(contents)).toEqual({ accepted: true })
  })

  it('saved_answer_is_read_on_next_poll_and_leaves_the_pending_queue', async () => {
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    expect(await answerRequest(valid, source, createLocalOperatorGate(true))).toEqual({ kind: 'answered', delivered: false })

    const snapshot = buildSnapshot(
      readSnapshotFiles({ io: fs, home: join(root, 'home') }, active),
      answeredAt,
    )

    expect(readFileSync(responses, 'utf8')).toBe(
      `${JSON.stringify({ id: 'r-1', at: answeredAt.toISOString(), answer: 'Use Postgres' })}\n`,
    )
    expect(snapshot.queue).toEqual([])
  })

  it.each([
    ['an invalid request id', { ...valid, requestId: 'has space' }],
    ['a missing answer', { workspaceId: 'w-active', requestId: 'r-1' }],
    ['an extra key', { ...valid, extra: true }],
  ])('invalid_request_is_refused_without_a_write for %s', async (_name, request) => {
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest(request, source, createLocalOperatorGate(true))

    expect(reply).toEqual({ kind: 'refused', reason: 'invalid-answer' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('multiline_answer_is_refused_without_a_write', async () => {
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest(
      { ...valid, answer: 'Use Postgres\nUse SQLite' },
      source,
      createLocalOperatorGate(true),
    )

    expect(reply).toEqual({ kind: 'refused', reason: 'invalid-answer' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it.each([
    ['an empty answer', ''],
    ['a blank answer', '   '],
    ['a carriage return', 'one\rtwo'],
    ['an oversize answer', 'x'.repeat(64 * 1024 + 1)],
    ['a non-string answer', 4],
  ])(
    'blank_carriage_return_oversize_and_non_string_answers_are_refused_without_a_write for %s',
    async (_name, answer) => {
      writeFileSync(responses, earlier)
      const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

      const reply = await answerRequest({ ...valid, answer }, source, createLocalOperatorGate(true))

      expect(reply).toEqual({ kind: 'refused', reason: 'invalid-answer' })
      expect(readFileSync(responses, 'utf8')).toBe(earlier)
    },
  )

  it('single_line_answer_at_the_64_kib_cap_is_saved', async () => {
    const answer = 'x'.repeat(64 * 1024)
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest({ ...valid, answer }, source, createLocalOperatorGate(true))

    expect(reply).toEqual({ kind: 'answered', delivered: false })
    expect(readFileSync(responses, 'utf8')).toBe(
      `${earlier}${JSON.stringify({ id: 'r-1', at: answeredAt.toISOString(), answer })}\n`,
    )
  })

  it('unknown_or_unadmitted_workspace_is_refused_without_a_write for an unknown id', async () => {
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    await expect(
      answerRequest({ ...valid, workspaceId: 'w-missing' }, source, createLocalOperatorGate(true)),
    ).resolves.toEqual({ kind: 'refused', reason: 'unknown-worktree' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('unknown_or_unadmitted_workspace_is_refused_without_a_write for an unadmitted workspace', async () => {
    const other = worktreeOf('other')
    const otherResponses = join(other, '.agent-flow', 'responses.jsonl')
    writeFileSync(otherResponses, earlier)
    source = createLocalWorktreeSource(descriptorOf('w-current', join(root, 'current')), [
      descriptorOf('w-active', active),
      { ...descriptorOf('w-other', other), projectId: 'project-other' },
    ])
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    await expect(
      answerRequest({ ...valid, workspaceId: 'w-other' }, source, createLocalOperatorGate(true)),
    ).resolves.toEqual({ kind: 'refused', reason: 'unknown-worktree' })
    expect(readFileSync(otherResponses, 'utf8')).toBe(earlier)
  })

  it.each([null, undefined])(
    'unknown_or_unadmitted_workspace_is_refused_without_a_write for current %s',
    async (current) => {
      writeFileSync(responses, earlier)
      source = { current: async () => current, list: async () => ({ entries: [] }) }
      const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

      await expect(answerRequest(valid, source, createLocalOperatorGate(true))).resolves.toEqual({
        kind: 'refused',
        reason: 'unknown-worktree',
      })
      expect(readFileSync(responses, 'utf8')).toBe(earlier)
    },
  )

  it('unknown_or_unadmitted_workspace_is_refused_without_a_write for an invalid root', async () => {
    writeFileSync(responses, earlier)
    const selected = { ...descriptorOf('w-active', active), worktreeRoot: 'relative' }
    source = createLocalWorktreeSource(descriptorOf('w-current', join(root, 'current')), [selected])
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    await expect(answerRequest(valid, source, createLocalOperatorGate(true))).resolves.toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('unknown_or_unadmitted_workspace_is_refused_without_a_write for a missing root', async () => {
    writeFileSync(responses, earlier)
    const selected = descriptorOf('w-active', join(root, 'missing'))
    source = createLocalWorktreeSource(descriptorOf('w-current', join(root, 'current')), [selected])
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    await expect(answerRequest(valid, source, createLocalOperatorGate(true))).resolves.toEqual({
      kind: 'refused',
      reason: 'unknown-worktree',
    })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('already_answered_request_is_refused_without_a_write', async () => {
    const answered = `${earlier}${JSON.stringify({
      id: 'r-1',
      at: '2026-12-01T09:50:00.000Z',
      answer: 'Use SQLite',
    })}\n`
    writeFileSync(responses, answered)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest(valid, source, createLocalOperatorGate(true))

    expect(reply).toEqual({ kind: 'refused', reason: 'already-answered' })
    expect(readFileSync(responses, 'utf8')).toBe(answered)
  })

  it('unreadable_or_unwritable_responses_file_is_refused_without_a_write when unreadable', async () => {
    writeFileSync(responses, earlier)
    const readOnly = (flags: unknown): boolean =>
      ((flags as number) & (fs.constants.O_WRONLY | fs.constants.O_RDWR)) === 0
    const unreadable = {
      ...fs,
      openSync: ((path: string, flags: unknown, mode?: number) => {
        if (path === responses && readOnly(flags)) {
          throw Object.assign(new Error('denied'), { code: 'EACCES' })
        }
        return fs.openSync(path, flags as number, mode)
      }) as typeof fs.openSync,
    }
    const answerRequest = createAnswerRequest({ io: unreadable, now: () => answeredAt })

    const reply = await answerRequest(valid, source, createLocalOperatorGate(true))

    expect(reply).toEqual({ kind: 'refused', reason: 'cannot-write' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('unreadable_or_unwritable_responses_file_is_refused_without_a_write when unwritable', async () => {
    writeFileSync(responses, earlier)
    let responseFd: number | undefined
    const unwritable = {
      ...fs,
      openSync: ((path: fs.PathLike, ...rest: unknown[]) => {
        const fd = (fs.openSync as (p: fs.PathLike, ...r: unknown[]) => number)(path, ...rest)
        if (String(path).endsWith('responses.jsonl')) responseFd = fd
        return fd
      }) as typeof fs.openSync,
      writeSync: ((fd: number, ...rest: unknown[]) => {
        if (fd === responseFd) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
        return (fs.writeSync as (f: number, ...r: unknown[]) => number)(fd, ...rest)
      }) as typeof fs.writeSync,
    }
    const answerRequest = createAnswerRequest({ io: unwritable, now: () => answeredAt })

    const reply = await answerRequest(valid, source, createLocalOperatorGate(true))

    expect(reply).toEqual({ kind: 'refused', reason: 'cannot-write' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('unauthenticated_answer_is_refused_without_a_write', async () => {
    writeFileSync(responses, earlier)
    let clockReads = 0
    let sourceReads = 0
    const watchedSource = {
      current: async () => {
        sourceReads += 1
        return source.current()
      },
      list: async (projectId: string) => {
        sourceReads += 1
        return source.list(projectId)
      },
    }
    const answerRequest = createAnswerRequest({
      io: fs,
      now: () => {
        clockReads += 1
        return answeredAt
      },
    })

    const reply = await answerRequest(valid, watchedSource, createLocalOperatorGate(false))

    expect(reply).toEqual({ kind: 'refused', reason: 'unauthenticated' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
    expect(clockReads).toBe(0)
    expect(sourceReads).toBe(0)
  })

  it.each([
    ['an undefined verdict', () => undefined],
    ['a null verdict', () => null],
    ['a truthy string verdict', () => 'yes'],
    ['a truthy number verdict', () => 1],
    [
      'a thrown error',
      () => {
        throw new Error('gate failed')
      },
    ],
    ['a rejected promise', () => Promise.reject(new Error('gate failed'))],
  ])('gate_that_throws_or_returns_non_true_refuses_the_answer for %s', async (_name, gate) => {
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest(valid, source, gate as unknown as LocalOperatorGate)

    expect(reply).toEqual({ kind: 'refused', reason: 'unauthenticated' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })

  it('unauthenticated_multiline_answer_is_refused_as_unauthenticated', async () => {
    writeFileSync(responses, earlier)
    const answerRequest = createAnswerRequest({ io: fs, now: () => answeredAt })

    const reply = await answerRequest(
      { ...valid, answer: 'Use Postgres\nUse SQLite' },
      source,
      createLocalOperatorGate(false),
    )

    expect(reply).toEqual({ kind: 'refused', reason: 'unauthenticated' })
    expect(readFileSync(responses, 'utf8')).toBe(earlier)
  })
})
