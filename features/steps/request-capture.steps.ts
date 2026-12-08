import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import type { SpawnSyncReturns } from 'node:child_process'
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'

type RequestWorld = {
  root: string
  worktree: string
  worktreeArgument: string
  before: Map<string, string>
  earlier: string
  result: SpawnSyncReturns<string>
  finished: readonly Finished[]
}

const launcher = fileURLToPath(new URL('../../capture/shared/bin/agent-flow-request.mjs', import.meta.url))

const maxTextLength = 1048576

const inProgress = (id: string, role: string): Record<string, unknown> => ({
  id,
  title: 'Implementation',
  role,
  status: 'in_progress',
  origin: 'planned',
  startedAt: '2026-10-22T09:00:00.000Z',
  endedAt: null,
})

const validRequest = (step: string): Record<string, unknown> => ({
  id: 'r-new',
  at: '2026-10-22T10:00:00Z',
  step,
  role: 'dev-a',
  type: 'question',
  text: 'Which table?',
  blocking: true,
})

const existingLines = (count: number): string =>
  Array.from({ length: count }, (_, index) => `${JSON.stringify({ ...validRequest('s1'), id: `r-${index + 1}` })}\n`).join('')

const agentFlowOf = (world: RequestWorld): string => join(world.worktree, '.agent-flow')
const requestsFile = (world: RequestWorld): string => join(agentFlowOf(world), 'requests.jsonl')
const outsideOf = (world: RequestWorld): string => join(world.root, 'outside')

// A FIFO is listed, never read: reading it would block.
const snapshotOf = (root: string): Map<string, string> => {
  const entries = new Map<string, string>()
  for (const relative of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    const path = join(root, relative)
    const stats = lstatSync(path)
    if (stats.isSymbolicLink()) entries.set(relative, `link:${readlinkSync(path)}`)
    else if (stats.isDirectory()) entries.set(relative, 'dir')
    else if (stats.isFIFO()) entries.set(relative, 'fifo')
    else entries.set(relative, `file:${readFileSync(path, 'utf8')}`)
  }
  return entries
}

const openWorktree = (world: RequestWorld): void => {
  world.root = realpathSync(mkdtempSync(join(tmpdir(), 'request-capture-')))
  world.worktree = join(world.root, 'worktree')
  world.worktreeArgument = world.worktree
  mkdirSync(agentFlowOf(world), { recursive: true })
  mkdirSync(outsideOf(world))
}

const redirections: Record<string, (world: RequestWorld) => void> = {
  'requests.jsonl symlinked to an outside file': (world) => {
    const moved = join(outsideOf(world), 'requests.jsonl')
    renameSync(requestsFile(world), moved)
    symlinkSync(moved, requestsFile(world))
  },
  'requests.jsonl is a FIFO': (world) => {
    rmSync(requestsFile(world))
    execFileSync('mkfifo', [requestsFile(world)])
  },
  'a worktree path going through ..': (world) => {
    mkdirSync(join(outsideOf(world), '.agent-flow'))
    writeFileSync(join(outsideOf(world), '.agent-flow', 'requests.jsonl'), existingLines(2))
    world.worktreeArgument = `${world.worktree}/../outside`
  },
  '.agent-flow symlinked to an outside folder': (world) => {
    const moved = join(outsideOf(world), 'agent-flow')
    renameSync(agentFlowOf(world), moved)
    symlinkSync(moved, agentFlowOf(world))
  },
}

// The lines the file held before the run; a missing file or a FIFO holds none (a FIFO is never read).
const readableOrEmpty = (path: string): string => {
  try {
    return lstatSync(path).isFile() ? readFileSync(path, 'utf8') : ''
  } catch {
    return ''
  }
}

const run = (world: RequestWorld, args: readonly string[]): void => {
  world.before = snapshotOf(world.root)
  world.result = spawnSync(process.execPath, [launcher, ...args], { cwd: world.root, encoding: 'utf8', timeout: 25_000 })
  assert.ifError(world.result.error)
}

const errorsOf = (world: RequestWorld): Record<string, unknown>[] => JSON.parse(world.result.stderr).errors

const repo = fileURLToPath(new URL('../../', import.meta.url))

// Each worker loads the command, reports ready, then waits for the go file so every write starts at the same moment.
const workerSource = `
import { existsSync } from 'node:fs'
import { register } from 'tsx/esm/api'
const [tsconfig, moduleUrl, goFile, ...args] = process.argv.slice(1)
register({ tsconfig })
const { runRequestCommand } = await import(moduleUrl)
process.stdout.write('ready\\n')
const pause = new Int32Array(new SharedArrayBuffer(4))
while (!existsSync(goFile)) Atomics.wait(pause, 0, 0, 1)
process.exitCode = runRequestCommand(args, (text) => process.stderr.write(text))
`

type Finished = { readonly status: number | null; readonly stderr: string }

const runWorker = (goFile: string, args: readonly string[], onReady: () => void): Promise<Finished> =>
  new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        workerSource,
        join(repo, 'tsconfig.json'),
        pathToFileURL(join(repo, 'capture/shared/src/request-append/command.ts')).href,
        goFile,
        ...args,
      ],
      { cwd: repo },
    )
    let ready = false
    let stderr = ''
    child.stdout.on('data', () => {
      if (!ready) onReady()
      ready = true
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('close', (status) => resolve({ status, stderr }))
  })

Given('a worktree whose requests.jsonl has {int} lines', function (this: RequestWorld, count: number): void {
  openWorktree(this)
  writeFileSync(requestsFile(this), existingLines(count))
})

Given('a worktree whose requests.jsonl is absent', function (this: RequestWorld): void {
  openWorktree(this)
})

Given('a worktree whose requests.jsonl is one byte short of taking the request', function (this: RequestWorld): void {
  openWorktree(this)
  const lineLength = Buffer.byteLength(`${JSON.stringify(validRequest('s1'))}\n`)
  writeFileSync(requestsFile(this), `${'x'.repeat(maxTextLength - lineLength)}\n`)
})

const writePlan = (world: RequestWorld, steps: Record<string, unknown>[]): void =>
  writeFileSync(
    join(agentFlowOf(world), 'plan.json'),
    JSON.stringify({ issue: '#175', title: 'Request capture', steps }),
  )

Given('the request plan has step {string} in progress', function (this: RequestWorld, id: string): void {
  writePlan(this, [inProgress(id, 'dev-a')])
})

Given(
  'the request plan has step {string} in progress for {string} and step {string} in progress for {string}',
  function (this: RequestWorld, first: string, firstRole: string, second: string, secondRole: string): void {
    writePlan(this, [inProgress(first, firstRole), inProgress(second, secondRole)])
  },
)

Given('the request plan has no step in progress', function (this: RequestWorld): void {
  writePlan(this, [{ ...inProgress('s1', 'dev-b'), status: 'todo', startedAt: null }])
})

Given(
  'the requests target is redirected outside .agent-flow by {string}',
  function (this: RequestWorld, redirection: string): void {
    const redirect = redirections[redirection]
    assert.ok(redirect !== undefined, `unknown redirection: ${redirection}`)
    redirect(this)
  },
)

When(
  'agent-flow-request is run with a valid request for step {string}',
  function (this: RequestWorld, step: string): void {
    this.earlier = readableOrEmpty(requestsFile(this))
    run(this, [this.worktreeArgument, JSON.stringify(validRequest(step))])
  },
)

When(
  'agent-flow-request is run with a valid request for step {string} with id {string}',
  function (this: RequestWorld, step: string, id: string): void {
    run(this, [this.worktreeArgument, JSON.stringify({ ...validRequest(step), id })])
  },
)

const flaws: Record<string, (request: Record<string, unknown>) => Record<string, unknown>> = {
  'an unknown type': (request) => ({ ...request, type: 'approval' }),
  'no blocking': ({ blocking: _blocking, ...request }) => request,
  'an id of 65 characters': (request) => ({ ...request, id: 'a'.repeat(65) }),
  'an id with a space': (request) => ({ ...request, id: 'r 1' }),
  'an empty id': (request) => ({ ...request, id: '' }),
}

When('agent-flow-request is run with a request that has {}', function (this: RequestWorld, flaw: string): void {
  const flawed = flaws[flaw]
  assert.ok(flawed !== undefined, `unknown flaw: ${flaw}`)
  run(this, [this.worktreeArgument, JSON.stringify(flawed(validRequest('s1')))])
})

When(
  'agent-flow-request is run with a request by {string} that has no step',
  function (this: RequestWorld, role: string): void {
    const { step: _step, ...request } = validRequest('s1')
    run(this, [this.worktreeArgument, JSON.stringify({ ...request, role })])
  },
)

When(
  'agent-flow-request is run with a request by {string} that names step {string}',
  function (this: RequestWorld, role: string, step: string): void {
    run(this, [this.worktreeArgument, JSON.stringify({ ...validRequest(step), role })])
  },
)

When(
  '{int} processes run agent-flow-request at the same moment with a valid request for step {string} with id {string}',
  { timeout: 60_000 },
  async function (this: RequestWorld, count: number, step: string, id: string): Promise<void> {
    const goFile = join(this.root, 'go')
    const args = [this.worktreeArgument, JSON.stringify({ ...validRequest(step), id })]
    let ready = 0
    this.finished = await Promise.all(
      Array.from({ length: count }, () =>
        runWorker(goFile, args, () => {
          ready += 1
          if (ready === count) writeFileSync(goFile, '')
        }),
      ),
    )
  },
)

When('agent-flow-request is run with {int} arguments',function (this: RequestWorld, count: number): void {
  run(this, [this.worktreeArgument, JSON.stringify(validRequest('s1')), 'extra'].slice(0, count))
})

Then('the command exits 0 with nothing on stdout or stderr', function (this: RequestWorld): void {
  assert.deepEqual(
    { status: this.result.status, stdout: this.result.stdout, stderr: this.result.stderr },
    { status: 0, stdout: '', stderr: '' },
  )
})

Then('the requests.jsonl has {int} lines', function (this: RequestWorld, count: number): void {
  assert.equal(readFileSync(requestsFile(this), 'utf8').split('\n').length - 1, count)
})

Then('the first {int} request lines are byte for byte unchanged', function (this: RequestWorld, count: number): void {
  assert.equal(this.earlier.split('\n').length - 1, count)
  assert.ok(readFileSync(requestsFile(this), 'utf8').startsWith(this.earlier))
})

Then('the command exits 1 with a JSON error on {string}', function (this: RequestWorld, file: string): void {
  assert.equal(this.result.status, 1, this.result.stderr)
  assert.equal(this.result.stdout, '')
  const [first] = errorsOf(this)
  assert.equal(first?.file, file)
})

Then(
  'the command exits 1 with a JSON error at line {int} on field {string}',
  function (this: RequestWorld, location: number, field: string): void {
    assert.equal(this.result.status, 1, this.result.stderr)
    assert.equal(this.result.stdout, '')
    const [first] = errorsOf(this)
    assert.deepEqual({ file: first?.file, location: first?.location, field: first?.field }, { file: 'requests.jsonl', location, field })
  },
)

Then('the command exits 1 with the error {string}', function (this: RequestWorld, message: string): void {
  assert.equal(this.result.status, 1, this.result.stderr)
  assert.equal(errorsOf(this)[0]?.message, message)
})

Then(
  'the command exits 1 with the error {string} on field {string} of {string}',
  function (this: RequestWorld, message: string, field: string, file: string): void {
    assert.equal(this.result.status, 1, this.result.stderr)
    assert.equal(this.result.stdout, '')
    const [first] = errorsOf(this)
    assert.deepEqual({ file: first?.file, field: first?.field, message: first?.message }, { file, field, message })
  },
)

Then(
  'the command exits 1 with the error {string} on field {string} of {string} at no line',
  function (this: RequestWorld, message: string, field: string, file: string): void {
    assert.equal(this.result.status, 1, this.result.stderr)
    assert.equal(this.result.stdout, '')
    assert.deepEqual(errorsOf(this), [{ file, location: null, field, message }])
  },
)

Then(
  'exactly one process exits 0 and every other exits 1 with the error {string} on field {string} of {string}',
  function (this: RequestWorld, message: string, field: string, file: string): void {
    const refusal = `${JSON.stringify({ errors: [{ file, location: null, field, message }] })}\n`
    const outcomes = this.finished.map(({ status, stderr }) => (status === 0 && stderr === '' ? 'written' : `${status} ${stderr}`))
    assert.deepEqual(outcomes.sort(), ['written', ...this.finished.slice(1).map(() => `1 ${refusal}`)].sort())
  },
)

Then('the .agent-flow folder holds only plan.json and requests.jsonl', function (this: RequestWorld): void {
  assert.deepEqual(readdirSync(agentFlowOf(this)).sort(), ['plan.json', 'requests.jsonl'])
})

Then('the last request line has step {string}',function (this: RequestWorld, step: string): void {
  const lines = readFileSync(requestsFile(this), 'utf8').trimEnd().split('\n')
  assert.equal(JSON.parse(lines.at(-1) ?? '').step, step)
})

Then('the command exits 2 with the usage {string}', function (this: RequestWorld, usage: string): void {
  assert.deepEqual(
    { status: this.result.status, stdout: this.result.stdout, stderr: this.result.stderr },
    { status: 2, stdout: '', stderr: `${usage}\n` },
  )
})

Then('the outside content and the requests.jsonl are unchanged', function (this: RequestWorld): void {
  assert.deepEqual(snapshotOf(this.root), this.before)
})

After(function (this: RequestWorld): void {
  if (this.root !== undefined) rmSync(this.root, { recursive: true, force: true })
})
