import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runPlanCommand } from './command'
import { bindIssue, checkBinding } from './index'
import { issueBindingFile } from '../shared/host-state'

const title = 'Seed plan.json on real runs'
const seededText = `${JSON.stringify({ issue: '#78', title, steps: [] }, null, 2)}\n`
const otherIssueText = seededText.replace('#78', '#34')
const usage = 'usage: agent-flow-plan <worktree> <issue> <title>\n'

let root: string
let worktree: string
let planPath: string
let errors: string[]

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'plan-command-')))
  worktree = join(root, 'worktree')
  planPath = join(worktree, '.agent-flow', 'plan.json')
  mkdirSync(worktree)
  errors = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const run = (...args: string[]): number => runPlanCommand(args, (text) => errors.push(text), root)

// Q5 (docs/technical/design/drift-detection.md section 8): the issue binding in the host state folder of
// the worktree, under the home, that agent-flow-scope takes the issue number from.
const bindingPath = (home: string): string =>
  join(
    home,
    '.local/state/agent-flow/worktrees',
    createHash('sha256').update(worktree).digest('hex'),
    issueBindingFile,
  )

describe('runPlanCommand', () => {
  it('seeds the plan, exits 0 and stays silent', () => {
    expect(run(worktree, '78', title)).toBe(0)
    expect(errors).toEqual([])
    expect(readFileSync(planPath, 'utf8')).toBe(seededText)
  })

  it.each<[string, string[]]>([
    ['no argument', []],
    ['two arguments', ['/tmp', '78']],
    ['four arguments', ['/tmp', '78', 'title', 'extra']],
  ])('prints the usage and exits 2 with %s', (_name, args) => {
    expect(run(...args)).toBe(2)
    expect(errors).toEqual([usage])
  })

  it('reports a plan of another issue as one JSON line and exits 3', () => {
    mkdirSync(join(worktree, '.agent-flow'))
    writeFileSync(planPath, otherIssueText)

    expect(run(worktree, '78', title)).toBe(3)
    expect(errors).toEqual([
      `${JSON.stringify({
        errors: [{ file: 'plan.json', location: null, field: null, message: 'already exists' }],
      })}\n`,
    ])
    expect(readFileSync(planPath, 'utf8')).toBe(otherIssueText)
  })

  it('exits 0 and stays silent when the plan already names the same issue', () => {
    mkdirSync(join(worktree, '.agent-flow'))
    writeFileSync(planPath, seededText.replace(title, 'Another title'))

    expect(run(worktree, '78', title)).toBe(0)
    expect(errors).toEqual([])
    expect(readFileSync(planPath, 'utf8')).toBe(seededText.replace(title, 'Another title'))
  })

  it.each<[string, string, string, string]>([
    ['an issue that is not a number', 'seventy-eight', title, 'issue'],
    ['an issue with a leading zero', '078', title, 'issue'],
    ['a blank title', '78', '   ', 'title'],
    ['an empty title', '78', '', 'title'],
  ])('reports %s, exits 1 and writes nothing', (_name, issue, titleArgument, field) => {
    expect(run(worktree, issue, titleArgument)).toBe(1)
    expect(errors).toHaveLength(1)
    expect(JSON.parse(errors[0] as string).errors[0]).toMatchObject({ file: 'plan.json', field })
    expect(() => readFileSync(planPath)).toThrow()
  })

  it('exits 1 and not 3 when the worktree cannot be resolved', () => {
    expect(run(join(root, 'absent'), '78', title)).toBe(1)
    expect(JSON.parse(errors[0] as string).errors[0]).toMatchObject({ message: 'worktree cannot be resolved' })
  })

  it('binds the worktree to the issue in host state once the plan is seeded', () => {
    expect(run(worktree, '78', title)).toBe(0)
    expect(readFileSync(bindingPath(root), 'utf8')).toBe('78')
  })

  it('refuses a later seed of another issue with exit 3, seeds no plan and keeps the first binding', () => {
    run(worktree, '78', title)
    rmSync(planPath)

    expect(run(worktree, '34', title)).toBe(3)
    expect(errors).toEqual([
      `${JSON.stringify({
        errors: [{ file: 'issue-binding', location: null, field: null, message: 'bound to another issue' }],
      })}\n`,
    ])
    expect(readFileSync(bindingPath(root), 'utf8')).toBe('78')
    expect(existsSync(planPath)).toBe(false)
  })

  it('exits 0 when the worktree is already bound to the same issue', () => {
    run(worktree, '78', title)
    rmSync(planPath)

    expect(run(worktree, '78', title)).toBe(0)
    expect(errors).toEqual([])
    expect(readFileSync(bindingPath(root), 'utf8')).toBe('78')
  })

  it('exits 1 when the existing binding is not a regular file', () => {
    mkdirSync(bindingPath(root), { recursive: true })

    expect(run(worktree, '78', title)).toBe(1)
    expect(JSON.parse(errors[0] as string).errors[0]).toMatchObject({
      file: 'issue-binding',
      message: 'must be a regular file, not a link',
    })
    expect(existsSync(planPath)).toBe(false)
  })

  it('writes no binding when the seed is refused', () => {
    mkdirSync(join(worktree, '.agent-flow'))
    writeFileSync(planPath, otherIssueText)

    expect(run(worktree, '78', title)).toBe(3)
    expect(existsSync(join(root, '.local'))).toBe(false)
  })

  it('exits 1 with the refusal when the home is not absolute', () => {
    expect(runPlanCommand([worktree, '78', title], (text) => errors.push(text), 'home')).toBe(1)
    expect(errors).toEqual([
      `${JSON.stringify({
        errors: [{ file: 'issue-binding', location: null, field: null, message: 'home must be an absolute path' }],
      })}\n`,
    ])
  })

  it('exits 1 when the binding cannot be written', () => {
    const folder = dirname(bindingPath(root))
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    chmodSync(folder, 0o500)

    expect(run(worktree, '78', title)).toBe(1)
    expect(JSON.parse(errors[0] as string).errors[0]).toMatchObject({
      file: 'issue-binding',
      message: 'cannot be written',
    })
    // The binding is written after the seed: the seeded plan.json stays (real-issue-run.md, events.md section 8).
    expect(existsSync(planPath)).toBe(true)
    chmodSync(folder, 0o700)
  })

  it('validates the issue before the binding: an invalid issue on a bound slot exits 1 and writes nothing', () => {
    run(worktree, '78', title)
    rmSync(planPath)
    errors = []

    expect(run(worktree, 'abc', title)).toBe(1)
    expect(errors).toHaveLength(1)
    expect(JSON.parse(errors[0] as string).errors[0]).toMatchObject({ file: 'plan.json', field: 'issue' })
    expect(existsSync(planPath)).toBe(false)
    expect(readFileSync(bindingPath(root), 'utf8')).toBe('78')
  })
})

describe('bindIssue', () => {
  it('refuses a worktree it cannot resolve and binds nothing', () => {
    expect(bindIssue(root, join(root, 'absent'), '78')).toEqual({
      accepted: false,
      errors: [{ file: 'issue-binding', location: null, field: null, message: 'worktree cannot be resolved' }],
    })
    expect(existsSync(join(root, '.local'))).toBe(false)
  })

  it('refuses a second binding to another issue and keeps the first', () => {
    bindIssue(root, worktree, '78')

    expect(bindIssue(root, worktree, '34')).toEqual({
      accepted: false,
      errors: [{ file: 'issue-binding', location: null, field: null, message: 'bound to another issue' }],
    })
    expect(bindIssue(root, worktree, '78')).toEqual({ accepted: true })
    expect(readFileSync(bindingPath(root), 'utf8')).toBe('78')
  })

  it('refuses a home that is not absolute and binds nothing', () => {
    expect(bindIssue('home', worktree, '78')).toEqual({
      accepted: false,
      errors: [{ file: 'issue-binding', location: null, field: null, message: 'home must be an absolute path' }],
    })
    expect(existsSync(join(root, '.local'))).toBe(false)
  })

  it('writes the binding 0600 and leaves no temporary file beside it', () => {
    bindIssue(root, worktree, '78')

    expect(statSync(bindingPath(root)).mode & 0o777).toBe(0o600)
    expect(readdirSync(dirname(bindingPath(root)))).toEqual(['issue-binding'])
  })
})

describe('checkBinding', () => {
  it('accepts an unbound worktree and creates nothing', () => {
    expect(checkBinding(root, worktree, '78')).toEqual({ accepted: true })
    expect(existsSync(join(root, '.local'))).toBe(false)
  })

  it('accepts the folder chain without a binding file', () => {
    mkdirSync(dirname(bindingPath(root)), { recursive: true })

    expect(checkBinding(root, worktree, '78')).toEqual({ accepted: true })
  })

  it('accepts the same issue and refuses another', () => {
    bindIssue(root, worktree, '78')

    expect(checkBinding(root, worktree, '78')).toEqual({ accepted: true })
    expect(checkBinding(root, worktree, '34')).toEqual({
      accepted: false,
      errors: [{ file: 'issue-binding', location: null, field: null, message: 'bound to another issue' }],
    })
  })

  it('refuses a worktree it cannot resolve', () => {
    expect(checkBinding(root, join(root, 'absent'), '78')).toEqual({
      accepted: false,
      errors: [{ file: 'issue-binding', location: null, field: null, message: 'worktree cannot be resolved' }],
    })
  })
})

describe('agent-flow-plan launcher', { timeout: 20_000 }, () => {
  const launcher = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'agent-flow-plan.mjs')

  it('seeds the plan from a shell and exits 0', () => {
    execFileSync(process.execPath, [launcher, worktree, '78', title], { cwd: root, env: { ...process.env, HOME: root } })

    expect(readFileSync(planPath, 'utf8')).toBe(seededText)
  })

  it('binds the issue under the HOME it runs with', () => {
    execFileSync(process.execPath, [launcher, worktree, '78', title], { cwd: root, env: { ...process.env, HOME: root } })

    expect(readFileSync(bindingPath(root), 'utf8')).toBe('78')
  })

  it('exits non-zero with the error on stderr when it refuses', () => {
    const result = spawnSync(process.execPath, [launcher, worktree, '0', title], {
      cwd: root,
      encoding: 'utf8',
    })

    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(JSON.parse(result.stderr).errors[0]).toMatchObject({ file: 'plan.json', field: 'issue' })
  })

  it('exits 3 when a plan of another issue exists and leaves it untouched', () => {
    mkdirSync(join(worktree, '.agent-flow'))
    writeFileSync(planPath, otherIssueText)

    const result = spawnSync(process.execPath, [launcher, worktree, '78', title], {
      cwd: root,
      encoding: 'utf8',
    })

    expect(result.status).toBe(3)
    expect(readFileSync(planPath, 'utf8')).toBe(otherIssueText)
  })
})
