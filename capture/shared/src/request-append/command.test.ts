import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runRequestCommand } from './command'

const request = {
  id: 'r-1',
  at: '2026-10-22T10:00:00Z',
  step: 's1',
  role: 'dev-a',
  type: 'question',
  text: 'Which table?',
  blocking: true,
}

const usage = 'usage: agent-flow-request <worktree> <request-json>\n'

let root: string
let worktree: string
let requestsPath: string
let errors: string[]

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'request-command-')))
  worktree = join(root, 'worktree')
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  requestsPath = join(worktree, '.agent-flow', 'requests.jsonl')
  writeFileSync(
    join(worktree, '.agent-flow', 'plan.json'),
    JSON.stringify({
      issue: '#175',
      title: 'Request capture',
      steps: [
        {
          id: 's1',
          title: 'Implementation',
          role: 'dev-a',
          status: 'in_progress',
          origin: 'planned',
          startedAt: '2026-10-22T09:00:00.000Z',
          endedAt: null,
        },
      ],
    }),
  )
  errors = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const run = (...args: string[]): number => runRequestCommand(args, (text) => errors.push(text))

describe('runRequestCommand', () => {
  it('appends the request, exits 0 and stays silent', () => {
    expect(run(worktree, JSON.stringify(request))).toBe(0)
    expect(errors).toEqual([])
    expect(readFileSync(requestsPath, 'utf8')).toBe(`${JSON.stringify(request)}\n`)
  })

  it.each<[string, string[]]>([
    ['no argument', []],
    ['one argument', ['/tmp']],
    ['three arguments', ['/tmp', '{}', 'extra']],
  ])('prints the usage and exits 2 with %s', (_name, args) => {
    expect(run(...args)).toBe(2)
    expect(errors).toEqual([usage])
  })

  it('refuses text that is not JSON and writes nothing', () => {
    expect(run(worktree, '{nope')).toBe(1)
    expect(errors).toEqual([
      `${JSON.stringify({
        errors: [{ file: 'requests.jsonl', location: null, field: null, message: 'is not valid JSON' }],
      })}\n`,
    ])
    expect(() => readFileSync(requestsPath)).toThrow()
  })

  it('reports a refusal as one JSON line and exits 1', () => {
    expect(run(join(root, 'missing'), JSON.stringify(request))).toBe(1)
    expect(errors).toEqual([
      `${JSON.stringify({
        errors: [{ file: 'requests.jsonl', location: null, field: null, message: 'worktree cannot be resolved' }],
      })}\n`,
    ])
  })
})

describe('agent-flow-request launcher', { timeout: 20_000 }, () => {
  const launcher = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'agent-flow-request.mjs')

  it('appends a request from a shell and exits 0', () => {
    execFileSync(process.execPath, [launcher, worktree, JSON.stringify(request)], { cwd: root })

    expect(readFileSync(requestsPath, 'utf8')).toBe(`${JSON.stringify(request)}\n`)
  })

  it('exits non-zero with the error on stderr when it refuses', () => {
    const result = spawnSync(process.execPath, [launcher, join(root, 'missing'), JSON.stringify(request)], {
      cwd: root,
      encoding: 'utf8',
    })

    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(JSON.parse(result.stderr).errors[0]).toMatchObject({ file: 'requests.jsonl' })
  })
})
