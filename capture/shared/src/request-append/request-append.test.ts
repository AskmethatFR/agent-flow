import { execFileSync } from 'node:child_process'
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendRequest } from './index'
import { createRequestAppender } from './request-append'

const nodeIo = { openSync, readSync, writeSync, closeSync, fstatSync, lstatSync }

const request = {
  id: 'r-1',
  at: '2026-10-22T10:00:00Z',
  step: 's1',
  role: 'dev-a',
  type: 'question',
  text: 'Which table?',
  blocking: true,
}

const refused = (message: string) => ({
  accepted: false,
  errors: [{ file: 'requests.jsonl', location: null, field: null, message }],
})

const maxTextLength = 1048576
const notRegular = 'must be a regular file, not a link'
const saturatedSpawnGuardMs = 15_000

let root: string
let worktree: string
let agentFlow: string
let requestsPath: string

const inProgress = (id: string, role: string) => ({
  id,
  title: 'Implementation',
  role,
  status: 'in_progress',
  origin: 'planned',
  startedAt: '2026-10-22T09:00:00.000Z',
  endedAt: null,
})

const writePlan = (...steps: Record<string, unknown>[]): void =>
  writeFileSync(join(agentFlow, 'plan.json'), JSON.stringify({ issue: '#175', title: 'Request capture', steps }))

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'request-append-')))
  worktree = join(root, 'worktree')
  agentFlow = join(worktree, '.agent-flow')
  requestsPath = join(agentFlow, 'requests.jsonl')
  mkdirSync(agentFlow, { recursive: true })
  writePlan(inProgress('s1', 'dev-a'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('appendRequest', () => {
  it('creates an absent file with the request as its one line', () => {
    expect(appendRequest(worktree, request)).toEqual({ accepted: true })
    expect(readFileSync(requestsPath, 'utf8')).toBe(`${JSON.stringify(request)}\n`)
  })

  it('appends after the earlier lines and leaves them byte for byte', () => {
    writeFileSync(requestsPath, 'old one\nold two\n')

    expect(appendRequest(worktree, request)).toEqual({ accepted: true })
    expect(readFileSync(requestsPath, 'utf8')).toBe(`old one\nold two\n${JSON.stringify(request)}\n`)
  })

  it('refuses a worktree that cannot be resolved', () => {
    expect(appendRequest(join(root, 'missing'), request)).toEqual(refused('worktree cannot be resolved'))
  })

  it('refuses a requests.jsonl that is a link to an outside file and leaves that file alone', () => {
    const outside = join(root, 'outside.jsonl')
    writeFileSync(outside, 'secret\n')
    symlinkSync(outside, requestsPath)

    expect(appendRequest(worktree, request)).toEqual(refused(notRegular))
    expect(readFileSync(outside, 'utf8')).toBe('secret\n')
  })

  it('refuses a requests.jsonl that is a FIFO without blocking', { timeout: saturatedSpawnGuardMs }, () => {
    execFileSync('mkfifo', [requestsPath])

    expect(appendRequest(worktree, request)).toEqual(refused(notRegular))
  })

  it('refuses a worktree path going through ..', () => {
    mkdirSync(join(root, 'outside', '.agent-flow'), { recursive: true })

    const result = appendRequest(`${worktree}/../outside`, request)

    expect(result).toEqual(refused('worktree must be an absolute path without . or .. segments'))
    expect(() => statSync(join(root, 'outside', '.agent-flow', 'requests.jsonl'))).toThrow()
  })

  it('refuses an .agent-flow that is a link to an outside folder', () => {
    const moved = join(root, 'moved')
    renameSync(agentFlow, moved)
    symlinkSync(moved, agentFlow)

    expect(appendRequest(worktree, request)).toEqual(refused('.agent-flow must be a real directory'))
    expect(() => statSync(join(moved, 'requests.jsonl'))).toThrow()
  })

  describe('the contract check before any write', () => {
    it('refuses a request that fails the contract with its per-line error and leaves an absent file absent', () => {
      const result = appendRequest(worktree, { ...request, type: 'approval' })

      expect(result).toMatchObject({
        accepted: false,
        errors: [{ file: 'requests.jsonl', location: 1, field: 'type' }],
      })
      expect(() => statSync(requestsPath)).toThrow()
    })

    it('leaves the earlier lines byte for byte when it refuses', () => {
      writeFileSync(requestsPath, 'old one\n')

      expect(appendRequest(worktree, { ...request, id: 'a b' })).toMatchObject({ accepted: false })
      expect(readFileSync(requestsPath, 'utf8')).toBe('old one\n')
    })
  })

  describe('a request that is not blocking', () => {
    it('is refused on the blocking field and leaves the file byte for byte', () => {
      writeFileSync(requestsPath, 'old one\n')

      expect(appendRequest(worktree, { ...request, blocking: false })).toEqual({
        accepted: false,
        errors: [{ file: 'requests.jsonl', location: null, field: 'blocking', message: 'must be true' }],
      })
      expect(readFileSync(requestsPath, 'utf8')).toBe('old one\n')
    })
  })

  describe('the id already in the file', () => {
    it('refuses a request whose id a valid line already holds and leaves the file byte for byte', () => {
      const earlier = `${JSON.stringify(request)}\n`
      writeFileSync(requestsPath, earlier)

      expect(appendRequest(worktree, { ...request, text: 'Another question?' })).toEqual({
        accepted: false,
        errors: [{ file: 'requests.jsonl', location: null, field: 'id', message: 'must be unique' }],
      })
      expect(readFileSync(requestsPath, 'utf8')).toBe(earlier)
    })

    it('appends a request whose id only a schema-invalid line holds', () => {
      const invalid = `${JSON.stringify({ ...request, type: 'approval' })}\n`
      writeFileSync(requestsPath, invalid)

      expect(appendRequest(worktree, request)).toEqual({ accepted: true })
      expect(readFileSync(requestsPath, 'utf8')).toBe(`${invalid}${JSON.stringify(request)}\n`)
    })
  })

  describe('the requests lock', () => {
    const lockPath = (): string => join(agentFlow, '.requests.lock')

    it('waits while another writer holds a fresh lock, then refuses as busy and keeps the lock', () => {
      writeFileSync(requestsPath, 'old one\n')
      writeFileSync(lockPath(), '')
      const waitMs = 100
      const appender = createRequestAppender(nodeIo, { waitMs, staleAfterMs: 60_000 })
      const started = performance.now()

      const result = appender(worktree, request)

      expect(performance.now() - started).toBeGreaterThanOrEqual(waitMs)
      expect(result).toEqual(refused('is busy; remove .agent-flow/.requests.lock only if no write is running'))
      expect(readFileSync(requestsPath, 'utf8')).toBe('old one\n')
      expect(existsSync(lockPath())).toBe(true)
    })

    it('refuses a stale lock without stealing it and writes nothing', () => {
      writeFileSync(requestsPath, 'old one\n')
      writeFileSync(lockPath(), '')
      const hourAgo = Date.now() / 1000 - 3600
      utimesSync(lockPath(), hourAgo, hourAgo)

      expect(appendRequest(worktree, request)).toEqual(
        refused('is locked by a stale lock file; remove .agent-flow/.requests.lock'),
      )
      expect(readFileSync(requestsPath, 'utf8')).toBe('old one\n')
      expect(existsSync(lockPath())).toBe(true)
    })

    it('removes the lock after each write, accepted or refused', () => {
      expect(appendRequest(worktree, request)).toEqual({ accepted: true })
      expect(readdirSync(agentFlow).sort()).toEqual(['plan.json', 'requests.jsonl'])

      expect(appendRequest(worktree, request)).toMatchObject({ accepted: false })
      expect(readdirSync(agentFlow).sort()).toEqual(['plan.json', 'requests.jsonl'])
    })
  })

  describe('the step in progress', () => {
    const { step: _step, ...withoutStep } = request
    const devB = { ...withoutStep, role: 'dev-b' }
    const stepRefusal = (message: string) => ({
      accepted: false,
      errors: [{ file: 'requests.jsonl', location: null, field: 'step', message }],
    })

    it('files a request with no step under the step in progress of its role', () => {
      writePlan(inProgress('s1', 'dev-b'), inProgress('s2', 'qa'))

      expect(appendRequest(worktree, devB)).toEqual({ accepted: true })
      expect(readFileSync(requestsPath, 'utf8')).toBe(`${JSON.stringify({ ...devB, step: 's1' })}\n`)
    })

    it('refuses a request that names another step than the one in progress for its role', () => {
      writePlan(inProgress('s1', 'dev-b'), inProgress('s2', 'qa'))
      writeFileSync(requestsPath, 'old one\n')

      expect(appendRequest(worktree, { ...devB, step: 's2' })).toEqual(stepRefusal('is not the step in progress'))
      expect(readFileSync(requestsPath, 'utf8')).toBe('old one\n')
    })

    it.each([
      ['has no step', devB],
      ['names the only step in progress', { ...devB, step: 's2' }],
    ])('refuses a request whose role has no step when another role has the only one: it %s', (_, named) => {
      writePlan(inProgress('s2', 'qa'))
      writeFileSync(requestsPath, 'old one\n')

      expect(appendRequest(worktree, named)).toEqual({
        accepted: false,
        errors: [{ file: 'requests.jsonl', location: null, field: 'role', message: 'has no step in progress' }],
      })
      expect(readFileSync(requestsPath, 'utf8')).toBe('old one\n')
    })

    it('refuses when no step is in progress and leaves an absent file absent', () => {
      writePlan({ ...inProgress('s1', 'dev-b'), status: 'todo', startedAt: null })

      expect(appendRequest(worktree, devB)).toEqual(stepRefusal('no step is in progress'))
      expect(() => statSync(requestsPath)).toThrow()
    })

    it('refuses on plan.json when the plan is missing', () => {
      rmSync(join(agentFlow, 'plan.json'))

      expect(appendRequest(worktree, request)).toEqual({
        accepted: false,
        errors: [{ file: 'plan.json', location: null, field: null, message: 'is missing' }],
      })
    })
  })

  describe('the file bound', () => {
    const lineLength = Buffer.byteLength(`${JSON.stringify(request)}\n`)
    const fillerOf = (size: number): string => `${'x'.repeat(size - 1)}\n`

    it('accepts an append that ends exactly at the bound', () => {
      writeFileSync(requestsPath, fillerOf(maxTextLength - lineLength))

      expect(appendRequest(worktree, request)).toEqual({ accepted: true })
      expect(statSync(requestsPath).size).toBe(maxTextLength)
    })

    it('refuses whole an append that goes one byte over', () => {
      const filler = fillerOf(maxTextLength - lineLength + 1)
      writeFileSync(requestsPath, filler)

      expect(appendRequest(worktree, request)).toEqual(refused(`exceeds ${maxTextLength} characters`))
      expect(readFileSync(requestsPath, 'utf8')).toBe(filler)
    })
  })
})
