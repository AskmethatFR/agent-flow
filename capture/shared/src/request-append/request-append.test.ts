import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendRequest } from './index'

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

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'request-append-')))
  worktree = join(root, 'worktree')
  agentFlow = join(worktree, '.agent-flow')
  requestsPath = join(agentFlow, 'requests.jsonl')
  mkdirSync(agentFlow, { recursive: true })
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
