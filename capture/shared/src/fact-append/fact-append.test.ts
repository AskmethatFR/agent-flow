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
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, win32 } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { createFactAppender, relativeFileOf } from './fact-append'
import { appendFact as appendFactOf } from './index'
import type { ObservedRun } from './index'

const realIo = { openSync, readSync, writeSync, closeSync, fstatSync, lstatSync }

// Each test's run ends five seconds after its own fixture is written and lasts a minute: the report
// (written in beforeEach, rewritten by a few tests) falls inside the run, mtime and ctime both,
// whatever the suite's duration.
const durationMs = 60_000
let at: string

type Tool = ObservedRun['tool']

const appendFact = (worktree: string, run: { agentType: unknown; statedRole?: unknown; at: string; durationMs?: number; tool?: Tool }) =>
  appendFactOf(worktree, { durationMs, tool: 'vitest', ...run }, home)

const stepOf = (id: string, role: string, status: string) => ({
  id,
  title: `${role}: step ${id}`,
  role,
  status,
  origin: 'planned',
  startedAt: status === 'todo' ? null : '2026-11-23T11:00:00.000Z',
  endedAt: null,
})

const planWith = (steps: readonly unknown[]): string =>
  JSON.stringify({ issue: '#128', title: 'Vitest fact capture', steps })

const vitestReport = (total: number, passed: number, failedSuites: number): string =>
  JSON.stringify({
    numTotalTests: total,
    numPassedTests: passed,
    numFailedTests: total - passed,
    numFailedTestSuites: failedSuites,
    testResults: [{ name: 'a.test.ts', message: 'AssertionError: expected 1 to be 2', assertionResults: [] }],
  })

let root: string
let home: string
let worktree: string
let agentFlow: string
let factsPath: string

// No test writes under the real home: the host record goes under a home inside the test root.
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'fact-append-')))
  home = join(root, 'home')
  mkdirSync(home)
  worktree = join(root, 'worktree')
  agentFlow = join(worktree, '.agent-flow')
  factsPath = join(agentFlow, 'verified-facts.jsonl')
  mkdirSync(agentFlow, { recursive: true })
  mkdirSync(join(worktree, 'reports', 'vitest'), { recursive: true })
  writeFileSync(join(agentFlow, 'plan.json'), planWith([stepOf('1', 'dev-a', 'in_progress'), stepOf('2', 'qa', 'in_progress')]))
  writeFileSync(join(worktree, 'reports', 'vitest', 'vitest.json'), vitestReport(5, 4, 1))
  at = new Date(Date.now() + 5000).toISOString()
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

// Agent types that name no role: the only-step and the several-steps tests both run over this table.
const roleLessAgentTypes: [string, unknown][] = [
  ['another prefix', 'other:qa'],
  ['the prefix twice', 'agentic-team:agentic-team:qa'],
  ['an agent name that is no role id', 'general-purpose'],
  ['the bare prefix', 'agentic-team:'],
  ['an empty agent type', ''],
  ['no agent type (the main session)', undefined],
  ['a non-string agent type', 42],
]

describe('appendFact', () => {
  it('appends the counts of the vitest report on the step of the host-observed role', () => {
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: '2', attachment: 'role', role: 'qa', roleFrom: 'host', passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  // verified-fact:2 (slice S21): the fingerprint is the first 128 bits of the SHA-256 of the message, in hex.
  it('appends each failed test with the fingerprint of its message and never the message', () => {
    const message = 'AssertionError: expected 2 to be 3'
    const failed = { fullName: 'counts three', status: 'failed', failureMessages: [message] }
    writeFileSync(
      join(worktree, 'reports', 'vitest', 'vitest.json'),
      JSON.stringify({
        numTotalTests: 5,
        numPassedTests: 4,
        numFailedTestSuites: 1,
        testResults: [{ name: 'core/src/drift/loop.test.ts', assertionResults: [failed] }],
      }),
    )
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    const fingerprint = createHash('sha256').update(message).digest('hex').slice(0, 32)
    const failures = [{ test: 'core/src/drift/loop.test.ts > counts three', fingerprint }]
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: '2', attachment: 'role', role: 'qa', roleFrom: 'host', passed: 4, total: 5, failedSuites: 1, failures })}\n`,
    )
  })

  // Security F1 on #235 (CWE-200): vitest writes a suite name as an absolute path; the line and its
  // host record keep it relative to the worktree, and drop a test whose file is outside it.
  const writeRedReport = (...names: string[]): void =>
    writeFileSync(
      join(worktree, 'reports', 'vitest', 'vitest.json'),
      JSON.stringify({
        numTotalTests: 5,
        numPassedTests: 4,
        numFailedTestSuites: 1,
        testResults: names.map((name) => ({
          name,
          assertionResults: [{ fullName: 'counts three', status: 'failed', failureMessages: ['boom'] }],
        })),
      }),
    )

  const recordPathOf = (): string => {
    const folder = createHash('sha256').update(worktree).digest('hex')
    return join(home, '.local', 'state', 'agent-flow', 'worktrees', folder, 'verified-facts.jsonl')
  }

  it('keeps a suite name under the worktree as a path relative to it, in the line and in its host record', () => {
    writeRedReport(join(worktree, 'core', 'src', 'x.test.ts'))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    for (const path of [factsPath, recordPathOf()]) {
      const text = readFileSync(path, 'utf8')
      expect(JSON.parse(text).failures).toEqual([{ test: 'core/src/x.test.ts > counts three', fingerprint: expect.any(String) }])
      expect(text).not.toContain(root)
    }
  })

  it.each([
    ['an absolute path outside the worktree', () => join(root, 'outside', 'x.test.ts')],
    ['a relative path leaving the worktree', () => join('..', 'outside', 'x.test.ts')],
    ['the worktree itself', () => worktree],
    ['the folder holding the worktree', () => root],
    ['an empty name', () => ''],
  ])('drops a failed test whose suite name is %s, keeping the others and the counts', (_case, nameOf) => {
    writeRedReport(nameOf(), join(worktree, 'a.test.ts'))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    const text = readFileSync(factsPath, 'utf8')
    expect(JSON.parse(text)).toMatchObject({ passed: 4, total: 5, failures: [{ test: 'a.test.ts > counts three' }] })
    expect(text).not.toContain(root)
    expect(text).not.toContain('outside')
  })

  // Security F2 on #235 (CWE-200): a test named from __filename carries a machine path in its name.
  it.each([
    ['the worktree path', () => `reads ${join(worktree, 'core', 'x.test.ts')}`],
    ['the home path', () => `reads ${join(home, 'notes.txt')}`],
  ])('drops a failed test whose name holds %s, keeping the others', (_case, fullNameOf) => {
    const failed = (fullName: string) => ({ fullName, status: 'failed', failureMessages: ['boom'] })
    writeFileSync(
      join(worktree, 'reports', 'vitest', 'vitest.json'),
      JSON.stringify({
        numTotalTests: 5,
        numPassedTests: 3,
        numFailedTestSuites: 1,
        testResults: [{ name: 'a.test.ts', assertionResults: [failed(fullNameOf()), failed('counts three')] }],
      }),
    )
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    const text = readFileSync(factsPath, 'utf8')
    expect(JSON.parse(text).failures).toEqual([{ test: 'a.test.ts > counts three', fingerprint: expect.any(String) }])
    expect(text).not.toContain(root)
  })

  it('marks the line only-step, keeping the host role, when the only step in progress is another role', () => {
    writeFileSync(join(agentFlow, 'plan.json'), planWith([stepOf('1', 'dev-a', 'in_progress')]))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: '1', attachment: 'only-step', role: 'qa', roleFrom: 'host', passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  it('marks the line role when the only step in progress is the role own step', () => {
    writeFileSync(join(agentFlow, 'plan.json'), planWith([stepOf('1', 'qa', 'in_progress')]))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '1', attachment: 'role' })
  })

  it('reads the role of an agent type with the agentic-team: prefix as host-observed', () => {
    expect(appendFact(worktree, { agentType: 'agentic-team:dev-a', at })).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '1', role: 'dev-a', roleFrom: 'host' })
  })

  it.each(roleLessAgentTypes)('marks the line only-step with no role for %s when one step alone is in progress', (_label, agentType) => {
    writeFileSync(join(agentFlow, 'plan.json'), planWith([stepOf('1', 'qa', 'in_progress')]))
    expect(appendFact(worktree, { agentType, at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: '1', attachment: 'only-step', role: null, roleFrom: null, passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  it.each(roleLessAgentTypes)('marks the line unattached with no role for %s when several steps are in progress', (_label, agentType) => {
    expect(appendFact(worktree, { agentType, at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: null, attachment: 'unattached', role: null, roleFrom: null, passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  it('marks the line unattached and keeps the host role when it has no step and several others are in progress', () => {
    writeFileSync(join(agentFlow, 'plan.json'), planWith([stepOf('1', 'dev-a', 'in_progress'), stepOf('2', 'dev-b', 'in_progress')]))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: null, attachment: 'unattached', role: 'qa', roleFrom: 'host', passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  it('records a role the agent states as agent-supplied when the host gave none', () => {
    expect(appendFact(worktree, { agentType: undefined, statedRole: 'dev-a', at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: '1', attachment: 'role', role: 'dev-a', roleFrom: 'agent', passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  it('ignores a role the agent states when the host gave one', () => {
    expect(appendFact(worktree, { agentType: 'qa', statedRole: 'dev-a', at })).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '2', role: 'qa', roleFrom: 'host' })
  })

  it.each([
    ['an id that is no role id', 'reviewer'],
    ['a role id in capitals', 'DEV-A'],
    ['a role id with a trailing space', 'dev-a '],
    ['an empty id', ''],
    ['a non-string id', 42],
  ])('records no role for a stated role that is %s', (_label, statedRole) => {
    expect(appendFact(worktree, { agentType: undefined, statedRole, at })).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: null, attachment: 'unattached', role: null, roleFrom: null })
  })

  it('asks for the step of no role, never of the empty role, so a role-less step is not matched', () => {
    writeFileSync(
      join(agentFlow, 'plan.json'),
      planWith([{ ...stepOf('1', '', 'in_progress'), title: 'a step with no role id' }, stepOf('2', 'dev-a', 'in_progress')]),
    )
    expect(appendFact(worktree, { agentType: undefined, at })).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: null, attachment: 'unattached', role: null, roleFrom: null })
  })

  it('writes nothing when the report at the vitest path is a cucumber-js report', () => {
    const scenario = { steps: [{ result: { status: 'passed' } }] }
    writeFileSync(join(worktree, 'reports', 'vitest', 'vitest.json'), JSON.stringify([{ elements: [scenario] }]))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', location: null, field: null, message: 'is not a vitest JSON report' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  it('writes nothing when the line would fail the contract check of verified-facts.jsonl', () => {
    const result = appendFact(worktree, { agentType: 'qa', at: at.replace('Z', '+00:00') })
    expect(result).toMatchObject({ accepted: false, errors: [{ file: 'verified-facts.jsonl', location: 1, field: 'at' }] })
    expect(existsSync(factsPath)).toBe(false)
  })

  it('writes under the realpath of a worktree given through a symlink', () => {
    const link = join(root, 'link')
    symlinkSync(worktree, link)
    expect(appendFact(link, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(JSON.parse(readFileSync(factsPath, 'utf8'))).toMatchObject({ step: '2', role: 'qa' })
  })

  it('refuses a .agent-flow that is a symlink and leaves its target untouched', () => {
    const elsewhere = join(root, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'plan.json'), readFileSync(join(agentFlow, 'plan.json')))
    rmSync(agentFlow, { recursive: true })
    symlinkSync(elsewhere, agentFlow)
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({
      accepted: false,
      errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message: '.agent-flow must be a real directory' }],
    })
    expect(readdirSync(elsewhere)).toEqual(['plan.json'])
  })

  it('refuses a symlinked verified-facts.jsonl and leaves its target untouched', () => {
    const outside = join(root, 'outside.jsonl')
    writeFileSync(outside, 'secret\n')
    symlinkSync(outside, factsPath)
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({
      accepted: false,
      errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message: 'must be a regular file, not a link' }],
    })
    expect(readFileSync(outside, 'utf8')).toBe('secret\n')
  })

  it('refuses whole an append that would pass MAX_TEXT_LENGTH and leaves the existing lines intact', () => {
    const existing = `${'x'.repeat(MAX_TEXT_LENGTH - 10)}\n`
    writeFileSync(factsPath, existing)
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({
      accepted: false,
      errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message: `exceeds ${MAX_TEXT_LENGTH} characters` }],
    })
    expect(readFileSync(factsPath, 'utf8')).toBe(existing)
  })

  // Folders (docs verified-facts.md S12, F5): reports/ and reports/vitest/ are lstat'ed, and O_NOFOLLOW
  // covers the last component only, so a linked folder would send the read outside the worktree.
  const outsideReport = () => {
    const outside = join(root, 'outside')
    mkdirSync(join(outside, 'vitest'), { recursive: true })
    writeFileSync(join(outside, 'vitest', 'vitest.json'), vitestReport(100, 99, 0))
    return outside
  }

  it.each<[string, string[], (outside: string) => string, string]>([
    ['reports/', ['reports'], (outside) => outside, 'reports must be a real directory'],
    ['reports/vitest/', ['reports', 'vitest'], (outside) => join(outside, 'vitest'), 'reports/vitest must be a real directory'],
  ])('refuses %s as a link, reads nothing through it and leaves its target untouched', (_label, folder, target, message) => {
    const outside = outsideReport()
    rmSync(join(worktree, ...folder), { recursive: true })
    symlinkSync(target(outside), join(worktree, ...folder))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', location: null, field: null, message }],
    })
    expect(existsSync(factsPath)).toBe(false)
    expect(readdirSync(join(outside, 'vitest'))).toEqual(['vitest.json'])
  })

  it('refuses reports/vitest as a file', () => {
    rmSync(join(worktree, 'reports', 'vitest'), { recursive: true })
    writeFileSync(join(worktree, 'reports', 'vitest'), '')
    expect(appendFact(worktree, { agentType: 'qa', at })).toMatchObject({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', message: 'reports/vitest must be a real directory' }],
    })
  })

  it('refuses a folder it cannot lstat, naming it', () => {
    const failing = createFactAppender({
      ...realIo,
      lstatSync: ((path: string, ...rest: never[]) => {
        if (path === join(worktree, 'reports')) throw Object.assign(new Error('denied'), { code: 'EACCES' })
        return (realIo.lstatSync as (path: string, ...rest: never[]) => unknown)(path, ...rest)
      }) as typeof lstatSync,
    })
    expect(failing(worktree, { agentType: 'qa', tool: 'vitest', at, durationMs }, home)).toMatchObject({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', message: 'reports cannot be read' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  // TOCTOU: a folder swapped for a link between its lstat and the open of the report. The folder
  // chain is resolved again after the open, as confined-append does for .agent-flow, and the
  // counts are dropped when it is no longer the real one.
  it.each([
    ['reports/', ['reports'], (outside: string) => outside],
    ['reports/vitest/', ['reports', 'vitest'], (outside: string) => join(outside, 'vitest')],
  ])('refuses a report read after %s was swapped for a link once checked', (_label, folder, target) => {
    const outside = outsideReport()
    const swapping = createFactAppender({
      ...realIo,
      openSync: ((path: string, ...rest: never[]) => {
        if (path.endsWith('vitest.json')) {
          renameSync(join(worktree, ...folder), join(root, 'moved'))
          symlinkSync(target(outside), join(worktree, ...folder))
        }
        return (realIo.openSync as (path: string, ...rest: never[]) => number)(path, ...rest)
      }) as typeof openSync,
    })
    expect(swapping(worktree, { agentType: 'qa', tool: 'vitest', at, durationMs }, home)).toMatchObject({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', message: 'reports/vitest must be a real directory' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  it('refuses a report whose folder is gone once read', () => {
    let reportOpened = false
    const moving = createFactAppender({
      ...realIo,
      openSync: ((path: string, ...rest: never[]) => {
        reportOpened ||= path.endsWith('vitest.json')
        return (realIo.openSync as (path: string, ...rest: never[]) => number)(path, ...rest)
      }) as typeof openSync,
      readSync: ((fd: number, ...rest: never[]) => {
        const count = (realIo.readSync as (fd: number, ...rest: never[]) => number)(fd, ...rest)
        if (reportOpened && existsSync(join(worktree, 'reports', 'vitest'))) {
          renameSync(join(worktree, 'reports', 'vitest'), join(root, 'moved'))
        }
        return count
      }) as typeof readSync,
    })
    expect(moving(worktree, { agentType: 'qa', tool: 'vitest', at, durationMs }, home)).toMatchObject({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', message: 'reports/vitest cannot be read' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  // TOCTOU, swap and revert (Security F4 on #128): the path the folder chain resolves to after the
  // read must still be the file that was read. The dev and inode of the read fd are compared with
  // the lstat of the report path once the folders are confirmed.
  const swapReport = (name: string): void => {
    const report = join(worktree, 'reports', 'vitest', 'vitest.json')
    writeFileSync(join(root, name), vitestReport(5, 4, 1))
    renameSync(join(root, name), report)
  }

  it.each<[string, () => void, (path: string, open: () => number) => number]>([
    [
      'the report replaced once opened',
      () => undefined,
      (_path, open) => {
        const fd = open()
        swapReport('replacement.json')
        return fd
      },
    ],
    [
      'the report removed once opened',
      () => undefined,
      (path, open) => {
        const fd = open()
        rmSync(path)
        return fd
      },
    ],
    [
      'reports/vitest/ swapped for a link to another report, then restored, around the open',
      () => {
        mkdirSync(join(root, 'outside', 'vitest'), { recursive: true })
        writeFileSync(join(root, 'outside', 'vitest', 'vitest.json'), vitestReport(100, 99, 0))
      },
      (_path, open) => {
        const folder = join(worktree, 'reports', 'vitest')
        renameSync(folder, join(root, 'moved'))
        symlinkSync(join(root, 'outside', 'vitest'), folder)
        const fd = open()
        rmSync(folder)
        renameSync(join(root, 'moved'), folder)
        return fd
      },
    ],
  ])('writes nothing for %s', (_label, arrange, aroundOpen) => {
    arrange()
    const swapping = createFactAppender({
      ...realIo,
      openSync: ((path: string, ...rest: never[]) => {
        const open = () => (realIo.openSync as (path: string, ...rest: never[]) => number)(path, ...rest)
        return path.endsWith('vitest.json') ? aroundOpen(path, open) : open()
      }) as typeof openSync,
    })
    expect(swapping(worktree, { agentType: 'qa', tool: 'vitest', at, durationMs }, home)).toEqual({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', location: null, field: null, message: 'was replaced once read' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  // An inode number is unique on one device only: a file of another device with the same inode
  // number is another file.
  it('writes nothing when the report path names a file of another device once read', () => {
    const report = join(worktree, 'reports', 'vitest', 'vitest.json')
    const otherDevice = createFactAppender({
      ...realIo,
      lstatSync: ((path: string) => {
        const stats = lstatSync(path)
        return path === report ? Object.assign(stats, { dev: stats.dev + 1 }) : stats
      }) as typeof lstatSync,
    })
    expect(otherDevice(worktree, { agentType: 'qa', tool: 'vitest', at, durationMs }, home)).toMatchObject({
      accepted: false,
      errors: [{ file: 'reports/vitest/vitest.json', message: 'was replaced once read' }],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each([
    ['a .. segment', () => `${worktree}/reports/..`],
    ['a . segment', () => `${root}/./worktree`],
    ['a relative path', () => 'worktree'],
  ])('refuses a worktree path with %s', (_label, worktreeOf) => {
    expect(appendFact(worktreeOf(), { agentType: 'qa', at })).toEqual({
      accepted: false,
      errors: [
        {
          file: 'verified-facts.jsonl',
          location: null,
          field: null,
          message: 'worktree must be an absolute path without . or .. segments',
        },
      ],
    })
    expect(existsSync(factsPath)).toBe(false)
  })

  it('marks the line unattached when no step is in progress', () => {
    writeFileSync(join(agentFlow, 'plan.json'), planWith([stepOf('1', 'qa', 'todo')]))
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: null, attachment: 'unattached', role: 'qa', roleFrom: 'host', passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  // #239: a failed scenario is filed as `<feature>:<scenario id>` with a fingerprint, never its message;
  // a feature outside the worktree (an absolute uri) is dropped, as a vitest suite outside it is.
  it('appends a failed cucumber-js scenario as its feature and scenario id with a fingerprint only', () => {
    const scenario = (message: string) => ({ tags: [{ name: '@scenario:S4' }], steps: [{ result: { status: 'failed', error_message: message } }] })
    writeReport(cucumberPath, JSON.stringify([
      { uri: 'features/phase-4/queue-core.feature', elements: [scenario('secret boom')] },
      { uri: '/elsewhere/x.feature', elements: [scenario('other')] },
    ]))
    expect(appendFact(worktree, { agentType: 'qa', tool: 'cucumber-js', at })).toEqual({ accepted: true })
    const text = readFileSync(factsPath, 'utf8')
    expect(text).not.toContain('secret boom')
    expect(JSON.parse(text).failures).toEqual([{ test: 'features/phase-4/queue-core.feature:S4', fingerprint: expect.stringMatching(/^[0-9a-f]{32}$/) }])
  })

  const refusedBy = (file: string, message: string) => ({ accepted: false, errors: [{ file, message }] })

  it.each<[string, () => string, object]>([
    [
      'the worktree cannot be resolved',
      () => join(root, 'missing'),
      refusedBy('verified-facts.jsonl', 'worktree cannot be resolved'),
    ],
    [
      '.agent-flow is missing',
      () => (rmSync(agentFlow, { recursive: true }), worktree),
      refusedBy('verified-facts.jsonl', '.agent-flow is missing'),
    ],
    [
      'plan.json is missing',
      () => (rmSync(join(agentFlow, 'plan.json')), worktree),
      refusedBy('plan.json', 'is missing'),
    ],
    [
      'plan.json is contract-invalid',
      () => (writeFileSync(join(agentFlow, 'plan.json'), '{"steps":"none"}'), worktree),
      { accepted: false, errors: [{ file: 'plan.json' }, { file: 'plan.json' }, { file: 'plan.json' }] },
    ],
    [
      'the report is missing',
      () => (rmSync(join(worktree, 'reports', 'vitest', 'vitest.json')), worktree),
      refusedBy('reports/vitest/vitest.json', 'is missing'),
    ],
    [
      'reports/ is missing',
      () => (rmSync(join(worktree, 'reports'), { recursive: true }), worktree),
      refusedBy('reports/vitest/vitest.json', 'reports is missing'),
    ],
    [
      'reports/vitest/ is missing',
      () => (rmSync(join(worktree, 'reports', 'vitest'), { recursive: true }), worktree),
      refusedBy('reports/vitest/vitest.json', 'reports/vitest is missing'),
    ],
    [
      'the report is not JSON',
      () => (writeFileSync(join(worktree, 'reports', 'vitest', 'vitest.json'), '{"numTotalTests":'), worktree),
      refusedBy('reports/vitest/vitest.json', 'is not valid JSON'),
    ],
  ])('writes nothing when %s', (_label, arrange, expected) => {
    expect(appendFact(arrange(), { agentType: 'qa', at })).toMatchObject(expected)
    expect(existsSync(factsPath)).toBe(false)
  })
})

// #131: a cucumber-js or Stryker run is read from its own fixed report path, under the same rules.
describe('appendFact of cucumber-js and Stryker runs', () => {
  const cucumberReport = (passed: number, total: number): string => {
    const scenario = (status: string) => ({ steps: [{ result: { status } }] })
    return JSON.stringify([{ elements: Array.from({ length: total }, (_, index) => scenario(index < passed ? 'passed' : 'failed')) }])
  }

  const strykerReport = (detected: number, surviving: number): string => {
    const statuses = [...Array<string>(detected).fill('Killed'), ...Array<string>(surviving).fill('Survived')]
    return JSON.stringify({ schemaVersion: '1.0', files: { 'a.ts': { mutants: statuses.map((status) => ({ status })) } } })
  }

  const writeReport = (path: string, text: string): void => {
    mkdirSync(dirname(join(worktree, path)), { recursive: true })
    writeFileSync(join(worktree, path), text)
  }

  const cucumberPath = 'reports/cucumber/cucumber.json'
  const strykerPath = 'reports/mutation/mutation.json'

  // DL-F1 on #131: Stryker's json reporter is off by default and the grammar refuses --reporters, so
  // the repo's own config must turn it on, or a real run never writes the report read here.
  it('reads a report the repo Stryker config writes: its reporters include json', () => {
    const config = JSON.parse(readFileSync(new URL('../../../../stryker.config.json', import.meta.url), 'utf8'))
    expect(config.reporters).toContain('json')
  })

  it.each<[Tool, string, string, object]>([
    ['cucumber-js', cucumberPath, cucumberReport(2, 3), { passed: 2, total: 3, failedSuites: 0 }],
    ['stryker', strykerPath, strykerReport(47, 1), { detected: 47, surviving: 1 }],
  ])('appends the counts of the %s report read at %s', (tool, path, text, counts) => {
    writeReport(path, text)
    expect(appendFact(worktree, { agentType: 'qa', tool, at })).toEqual({ accepted: true })
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool, step: '2', attachment: 'role', role: 'qa', roleFrom: 'host', ...counts })}\n`,
    )
  })

  const refusedBy = (file: string, message: string) => ({ accepted: false, errors: [{ file, location: null, field: null, message }] })

  it.each<[string, Tool, string, string, string]>([
    ['a vitest report at the cucumber-js path', 'cucumber-js', cucumberPath, vitestReport(5, 4, 1), 'is not a cucumber-js JSON report'],
    ['a Stryker report with no mutant to score', 'stryker', strykerPath, strykerReport(0, 0), 'has no mutant to score'],
    ['a cucumber-js report one character past the bound', 'cucumber-js', cucumberPath, cucumberReport(2, 3).padEnd(MAX_TEXT_LENGTH + 1), `exceeds ${MAX_TEXT_LENGTH} characters`],
    ['a Stryker report one character past the bound', 'stryker', strykerPath, strykerReport(47, 1).padEnd(MAX_TEXT_LENGTH + 1), `exceeds ${MAX_TEXT_LENGTH} characters`],
    ['a Stryker report at 279.7% of the bound', 'stryker', strykerPath, strykerReport(47, 1).padEnd(2_932_594), `exceeds ${MAX_TEXT_LENGTH} characters`],
  ])('writes nothing for %s', (_label, tool, path, text, message) => {
    writeReport(path, text)
    expect(appendFact(worktree, { agentType: 'qa', tool, at })).toEqual(refusedBy(path, message))
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each<[Tool, string, string]>([
    ['cucumber-js', cucumberPath, cucumberReport(2, 3)],
    ['stryker', strykerPath, strykerReport(47, 1)],
  ])('reads a %s report of exactly MAX_TEXT_LENGTH characters', (tool, path, text) => {
    writeReport(path, text.padEnd(MAX_TEXT_LENGTH))
    expect(appendFact(worktree, { agentType: 'qa', tool, at })).toEqual({ accepted: true })
  })

  it.each<[Tool, string, string]>([
    ['cucumber-js', cucumberPath, 'reports/cucumber'],
    ['stryker', strykerPath, 'reports/mutation'],
  ])('refuses the %s report folder as a link and reads nothing through it', (tool, path, folder) => {
    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, path.split('/').at(-1) as string), tool === 'stryker' ? strykerReport(1, 0) : cucumberReport(1, 1))
    symlinkSync(outside, join(worktree, folder))
    expect(appendFact(worktree, { agentType: 'qa', tool, at })).toEqual(refusedBy(path, `${folder} must be a real directory`))
    expect(existsSync(factsPath)).toBe(false)
  })

  // TOCTOU: the tool's own folder, not reports/vitest, is resolved again once its report is open.
  it.each<[Tool, string, string]>([
    ['cucumber-js', cucumberPath, 'reports/cucumber'],
    ['stryker', strykerPath, 'reports/mutation'],
  ])('refuses a %s report read after its folder was swapped for a link once checked', (tool, path, folder) => {
    writeReport(path, tool === 'stryker' ? strykerReport(47, 1) : cucumberReport(2, 3))
    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, path.split('/').at(-1) as string), tool === 'stryker' ? strykerReport(1, 0) : cucumberReport(1, 1))
    const swapping = createFactAppender({
      ...realIo,
      openSync: ((file: string, ...rest: never[]) => {
        if (file === join(worktree, path)) {
          renameSync(join(worktree, folder), join(root, 'moved'))
          symlinkSync(outside, join(worktree, folder))
        }
        return (realIo.openSync as (file: string, ...rest: never[]) => number)(file, ...rest)
      }) as typeof openSync,
    })
    expect(swapping(worktree, { agentType: 'qa', tool, at, durationMs }, home)).toEqual(refusedBy(path, `${folder} must be a real directory`))
    expect(existsSync(factsPath)).toBe(false)
  })

  it.each<[Tool, string, string]>([
    ['cucumber-js', cucumberPath, 'reports/cucumber'],
    ['stryker', strykerPath, 'reports/mutation'],
  ])('refuses a %s report whose folder is gone once read', (tool, path, folder) => {
    writeReport(path, tool === 'stryker' ? strykerReport(47, 1) : cucumberReport(2, 3))
    // plan.json is read first: the folder goes only once the report itself is open.
    let reportOpened = false
    const moving = createFactAppender({
      ...realIo,
      openSync: ((file: string, ...rest: never[]) => {
        reportOpened ||= file === join(worktree, path)
        return (realIo.openSync as (file: string, ...rest: never[]) => number)(file, ...rest)
      }) as typeof openSync,
      readSync: ((fd: number, ...rest: never[]) => {
        const count = (realIo.readSync as (fd: number, ...rest: never[]) => number)(fd, ...rest)
        if (!reportOpened) return count
        if (existsSync(join(worktree, folder))) renameSync(join(worktree, folder), join(root, 'moved'))
        return count
      }) as typeof readSync,
    })
    expect(moving(worktree, { agentType: 'qa', tool, at, durationMs }, home)).toMatchObject(refusedBy(path, `${folder} cannot be read`))
    expect(existsSync(factsPath)).toBe(false)
  })
})

// Host record (docs/technical/decisions/verified-facts.md S17): each line the worktree append accepts
// is also appended, byte for byte, to verified-facts.jsonl in the host state folder, and only after it.
describe('appendFact host record', () => {
  const recordPath = (): string =>
    join(home, '.local/state/agent-flow/worktrees', createHash('sha256').update(worktree).digest('hex'), 'verified-facts.jsonl')

  const recordRefusal = (message: string) => ({
    accepted: false,
    errors: [{ file: 'verified-facts.jsonl', location: null, field: null, message }],
  })

  it('keeps each line written in the record, byte for byte and in the same order', () => {
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    expect(readFileSync(recordPath(), 'utf8')).toBe(readFileSync(factsPath, 'utf8'))
    const later = new Date(Date.parse(at) + 1000).toISOString()
    expect(appendFact(worktree, { agentType: 'qa', at: later })).toEqual({ accepted: true })
    const facts = readFileSync(factsPath, 'utf8')
    expect(facts.split('\n')).toHaveLength(3)
    expect(readFileSync(recordPath(), 'utf8')).toBe(facts)
  })

  // The worktree append is refused: nothing goes to the record, whether it held a line or not.
  const refusedWorktreeAppend: [string, () => void, string][] = [
    [
      'a symlinked verified-facts.jsonl',
      () => {
        writeFileSync(join(root, 'outside.jsonl'), 'secret\n')
        rmSync(factsPath, { force: true })
        symlinkSync(join(root, 'outside.jsonl'), factsPath)
      },
      'must be a regular file, not a link',
    ],
    [
      'an append past MAX_TEXT_LENGTH',
      () => writeFileSync(factsPath, `${'x'.repeat(MAX_TEXT_LENGTH - 10)}\n`),
      `exceeds ${MAX_TEXT_LENGTH} characters`,
    ],
  ]

  it.each(refusedWorktreeAppend)('writes no record when the worktree append is refused: %s', (_label, arrange, message) => {
    arrange()
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual(recordRefusal(message))
    expect(existsSync(recordPath())).toBe(false)
  })

  it.each(refusedWorktreeAppend)('leaves the record it holds unchanged when the worktree append is refused: %s', (_label, arrange) => {
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual({ accepted: true })
    const kept = readFileSync(recordPath(), 'utf8')
    arrange()
    expect(appendFact(worktree, { agentType: 'qa', at })).toMatchObject({ accepted: false })
    expect(readFileSync(recordPath(), 'utf8')).toBe(kept)
  })

  // The record append is refused: the worktree line stays, and the refusal is returned.
  it.each<[string, () => void, string]>([
    [
      'a symlinked record',
      () => {
        writeFileSync(join(root, 'outside.jsonl'), 'secret\n')
        mkdirSync(dirname(recordPath()), { recursive: true })
        symlinkSync(join(root, 'outside.jsonl'), recordPath())
      },
      'must be a regular file, not a link',
    ],
    [
      'an oversized record',
      () => {
        mkdirSync(dirname(recordPath()), { recursive: true })
        writeFileSync(recordPath(), `${'x'.repeat(MAX_TEXT_LENGTH - 10)}\n`)
      },
      `exceeds ${MAX_TEXT_LENGTH} characters`,
    ],
  ])('keeps the worktree line and refuses with %s', (_label, arrange, message) => {
    arrange()
    expect(appendFact(worktree, { agentType: 'qa', at })).toEqual(recordRefusal(message))
    expect(readFileSync(factsPath, 'utf8')).toBe(
      `${JSON.stringify({ at, tool: 'vitest', step: '2', attachment: 'role', role: 'qa', roleFrom: 'host', passed: 4, total: 5, failedSuites: 1 })}\n`,
    )
  })

  it('leaves the target of a symlinked record untouched', () => {
    writeFileSync(join(root, 'outside.jsonl'), 'secret\n')
    mkdirSync(dirname(recordPath()), { recursive: true })
    symlinkSync(join(root, 'outside.jsonl'), recordPath())
    appendFact(worktree, { agentType: 'qa', at })
    expect(readFileSync(join(root, 'outside.jsonl'), 'utf8')).toBe('secret\n')
  })

  it('keeps the worktree line and refuses when the home cannot be resolved', () => {
    expect(appendFactOf(worktree, { agentType: 'qa', tool: 'vitest', at, durationMs }, join(root, 'missing-home'))).toEqual(
      recordRefusal('home cannot be resolved'),
    )
    expect(readFileSync(factsPath, 'utf8')).toContain('"tool":"vitest"')
  })
})

// Freshness (docs/technical/decisions/verified-facts.md S12): the report counts only when its mtime
// and its ctime, both from the fstat of the opened file, fall in [at - durationMs, at]. utimes
// sets the mtime to any instant, but the ctime becomes the real time of that call, so a test
// builds a window around the ctime it reads back, or puts the window away from the real clock.
describe('appendFact report freshness', () => {
  const stale = {
    accepted: false,
    errors: [{ file: 'reports/vitest/vitest.json', location: null, field: null, message: 'was not written during the run' }],
  }

  const runOf = (end: number, duration: number) => ({
    agentType: 'qa',
    at: new Date(end).toISOString(),
    durationMs: duration,
  })

  // Sets the mtime (seconds are a double: the ms are only as exact as the kernel stores them) and
  // reads both times back as the fstat of the report gives them, in whole milliseconds.
  const touched = (mtimeMs: number) => {
    const report = join(worktree, 'reports', 'vitest', 'vitest.json')
    utimesSync(report, mtimeMs / 1000, mtimeMs / 1000)
    const { mtimeMs: mtime, ctimeMs: ctime } = statSync(report)
    return { mtime: Math.floor(mtime), ctime: Math.floor(ctime) }
  }

  it('writes nothing for a report written before the run', () => {
    const { ctime } = touched(Date.now())
    expect(appendFact(worktree, runOf(ctime + 10_000, 1000))).toEqual(stale)
    expect(existsSync(factsPath)).toBe(false)
  })

  it('writes nothing for a report whose mtime was moved into the run but which was changed before it', () => {
    const end = Date.now() + 10_000
    touched(end - 500)
    expect(appendFact(worktree, runOf(end, 1000))).toEqual(stale)
    expect(existsSync(factsPath)).toBe(false)
    expect(appendFact(worktree, runOf(end, 60_000))).toEqual({ accepted: true })
  })

  // The mtime is set to a fraction of a millisecond, except for the run start: there it is a whole
  // second, so that it is exactly the start (a fraction would make `>` and `>=` the same).
  it.each<[string, (now: number) => number, (mtime: number, ctime: number) => [number, number], (mtime: number, ctime: number) => [number, number]]>([
    ['the run end is the ctime', (now) => now - 100, (_m, c) => [c, 5000], (_m, c) => [c - 1, 5000]],
    ['the run start is the ctime', (now) => now + 2500.5, (_m, c) => [c + 5000, 5000], (_m, c) => [c + 5000, 4999]],
    ['the run end is the mtime', (now) => now + 5000.5, (m) => [m, 60_000], (m) => [m - 1, 60_000]],
    ['the run start is the mtime', (now) => Math.floor(now / 1000) * 1000 - 3000, (m) => [m + 60_000, 60_000], (m) => [m + 60_000, 59_999]],
  ])('takes a report when %s, and refuses it one millisecond outside', (_label, mtimeOf, inside, outside) => {
    const { mtime, ctime } = touched(mtimeOf(Date.now()))
    expect(appendFact(worktree, runOf(...outside(mtime, ctime)))).toEqual(stale)
    expect(existsSync(factsPath)).toBe(false)
    expect(appendFact(worktree, runOf(...inside(mtime, ctime)))).toEqual({ accepted: true })
  })
})

// Security F3 on #235 (CWE-200): on Windows, path.relative across drives returns the absolute path
// itself, which starts with a drive letter, not with "..". Node's own win32 path module drives it.
describe('relativeFileOf on Windows paths', () => {
  it.each([
    ['a file on another drive', 'D:\\Users\\dev\\w\\a.test.ts', undefined],
    ['a file above the worktree', 'C:\\Users\\dev\\a.test.ts', undefined],
    // Dev-lead F1: the id always uses '/', as vitest names, the ADR and the feature ids do.
    ['a file under the worktree', 'C:\\Users\\dev\\w\\core\\a.test.ts', 'core/a.test.ts'],
    ['a relative name', 'core\\a.test.ts', 'core/a.test.ts'],
  ])('maps %s', (_case, file, expected) => {
    expect(relativeFileOf('C:\\Users\\dev\\w', win32)(file)).toBe(expected)
  })
})
