import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStepTimingPlugin } from './plugin'

const instant = new Date('2026-01-01T10:00:00.000Z')

const stepOf = (id: string) => ({
  id,
  title: id,
  role: 'dev-a',
  status: 'todo',
  origin: 'planned',
  startedAt: null,
  endedAt: null,
})

type Callback = (event: unknown) => unknown

const hostDouble = () => {
  const hooks: { name: string; callback: Callback }[] = []
  return { hooks, ctx: { tool: { hook: (name: string, callback: Callback) => void hooks.push({ name, callback }) } } }
}

const inProgress = (content: string) => ({
  tool: 'todowrite',
  status: 'completed',
  input: { todos: [{ content, status: 'in_progress' }] },
})

let root: string
let worktree: string
let planPath: string

const stepsNow = (): Record<string, unknown>[] => JSON.parse(readFileSync(planPath, 'utf8')).steps

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'opencode-plugin-')))
  worktree = join(root, 'worktree')
  mkdirSync(join(worktree, '.agent-flow'), { recursive: true })
  planPath = join(worktree, '.agent-flow', 'plan.json')
  writeFileSync(planPath, JSON.stringify({ issue: '#15', title: 'Step timing', steps: [stepOf('Implementation')] }))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('createStepTimingPlugin', () => {
  it('has a stable id', () => {
    expect(createStepTimingPlugin({ worktree, now: () => instant }).id).toBe('agent-flow.step-timing')
  })

  it('registers exactly one hook, execute.after', async () => {
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree, now: () => instant }).setup(ctx)
    expect(hooks.map((hook) => hook.name)).toEqual(['execute.after'])
  })

  it('records a step through the registered hook with the injected time', async () => {
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree, now: () => instant }).setup(ctx)
    hooks[0]?.callback(inProgress('Implementation'))
    expect(stepsNow()[0]).toMatchObject({ status: 'in_progress', startedAt: instant.toISOString() })
  })

  it.each([undefined, ''])('is inert when the worktree is %j', async (empty) => {
    const { hooks, ctx } = hostDouble()
    const disposer = await createStepTimingPlugin({ worktree: empty, now: () => instant }).setup(ctx)
    expect(hooks).toEqual([])
    expect(disposer).toBeUndefined()
    expect(stepsNow()[0]).toMatchObject({ status: 'todo' })
  })

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['without tool', {}],
    ['a null tool', { tool: null }],
    ['a tool without hook', { tool: {} }],
    ['a non-function hook', { tool: { hook: 'execute.after' } }],
  ])('registers nothing and does not throw for a ctx of %s', async (_name, ctx) => {
    const plugin = createStepTimingPlugin({ worktree, now: () => instant })
    await expect(Promise.resolve(plugin.setup(ctx as never))).resolves.toBeUndefined()
    expect(stepsNow()[0]).toMatchObject({ status: 'todo' })
  })

  it('swallows a throwing event getter, silently', async () => {
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree, now: () => instant }).setup(ctx)
    const hostile = {
      get tool(): string {
        throw new Error('boom')
      },
    }
    const writes: string[] = []
    const out = process.stdout.write
    const err = process.stderr.write
    process.stdout.write = ((chunk: string) => void writes.push(String(chunk))) as never
    process.stderr.write = ((chunk: string) => void writes.push(String(chunk))) as never
    try {
      expect(hooks[0]?.callback(hostile)).toBeUndefined()
    } finally {
      process.stdout.write = out
      process.stderr.write = err
    }
    expect(writes).toEqual([])
  })

  it('swallows a throwing clock', async () => {
    const { hooks, ctx } = hostDouble()
    const clock = (): Date => {
      throw new Error('clock')
    }
    await createStepTimingPlugin({ worktree, now: clock }).setup(ctx)
    expect(hooks[0]?.callback(inProgress('Implementation'))).toBeUndefined()
    expect(stepsNow()[0]).toMatchObject({ status: 'todo' })
  })

  it('paseo_launched_open_code_started_todo_shows_current_within_one_poll', async () => {
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree: undefined, now: () => instant }).setup({
      ...ctx,
      location: { directory: worktree },
    })
    hooks[0]?.callback(inProgress('Implementation'))
    expect(stepsNow()[0]).toMatchObject({ status: 'in_progress', startedAt: instant.toISOString() })
  })

  const paseoLaunched = async () => {
    const { hooks, ctx } = hostDouble()
    let sessionHooks = 0
    await createStepTimingPlugin({ worktree: undefined, now: () => instant }).setup({
      ...ctx,
      location: { directory: worktree },
      session: {
        hook: () => {
          sessionHooks += 1
        },
      },
    } as never)
    return { hooks, sessionHooks: () => sessionHooks }
  }

  it('paseo_launched_open_code_completed_todo_shows_done_within_one_poll', async () => {
    const { hooks } = await paseoLaunched()
    hooks[0]?.callback(inProgress('Implementation'))
    hooks[0]?.callback({
      tool: 'todowrite',
      status: 'completed',
      input: { todos: [{ content: 'Implementation', status: 'completed' }] },
    })
    expect(stepsNow()[0]).toMatchObject({ status: 'done', endedAt: instant.toISOString() })
  })

  it('paseo_launched_open_code_turn_without_todo_update_leaves_rail_unchanged', async () => {
    const { hooks } = await paseoLaunched()
    const before = readFileSync(planPath, 'utf8')
    hooks[0]?.callback({ tool: 'read', status: 'completed', input: { filePath: 'README.md' } })
    expect(readFileSync(planPath, 'utf8')).toBe(before)
  })

  it('paseo_launched_open_code_capture_adds_no_agent_facing_setup', async () => {
    const { hooks, sessionHooks } = await paseoLaunched()
    hooks[0]?.callback(inProgress('Implementation'))
    expect(hooks.map((hook) => hook.name)).toEqual(['execute.after'])
    expect(sessionHooks()).toBe(0)
    expect(readdirSync(worktree)).toEqual(['.agent-flow'])
    expect(readdirSync(join(worktree, '.agent-flow'))).toEqual(['plan.json'])
  })

  it('paseo_launched_location_without_a_plan_stays_untouched', async () => {
    rmSync(join(worktree, '.agent-flow'), { recursive: true })
    const { hooks } = await paseoLaunched()
    hooks[0]?.callback(inProgress('Implementation'))
    expect(readdirSync(worktree)).toEqual([])
  })

  it.each([
    ['missing', undefined],
    ['not a string', 7],
    ['empty', ''],
    ['relative', '../worktree'],
  ])('falls back to the configured worktree when the host directory is %s', async (_name, directory) => {
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree, now: () => instant }).setup({ ...ctx, location: { directory } })
    hooks[0]?.callback(inProgress('Implementation'))
    expect(stepsNow()[0]).toMatchObject({ status: 'in_progress' })
  })

  it.each([
    ['not a string', 7],
    ['empty', ''],
    ['relative', '../worktree'],
  ])('registers nothing without a configured worktree when the host directory is %s', async (_name, directory) => {
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree: undefined, now: () => instant }).setup({ ...ctx, location: { directory } })
    expect(hooks).toEqual([])
  })

  it('prefers the host directory over the configured worktree', async () => {
    const { hooks, ctx } = hostDouble()
    const other = join(root, 'other')
    await createStepTimingPlugin({ worktree: other, now: () => instant }).setup({
      ...ctx,
      location: { directory: worktree },
    })
    hooks[0]?.callback(inProgress('Implementation'))
    expect(stepsNow()[0]).toMatchObject({ status: 'in_progress' })
  })

  it('keeps preparing the .agent-flow directory of a configured worktree that has none', async () => {
    rmSync(join(worktree, '.agent-flow'), { recursive: true })
    const { hooks, ctx } = hostDouble()
    await createStepTimingPlugin({ worktree, now: () => instant }).setup(ctx)
    hooks[0]?.callback(inProgress('Implementation'))
    expect(readdirSync(worktree)).toEqual(['.agent-flow'])
  })

  it('writes nothing after the disposer ran', async () => {
    const { hooks, ctx } = hostDouble()
    const disposer = await createStepTimingPlugin({ worktree, now: () => instant }).setup(ctx)
    expect(typeof disposer).toBe('function')
    ;(disposer as () => void)()
    hooks[0]?.callback(inProgress('Implementation'))
    expect(stepsNow()[0]).toMatchObject({ status: 'todo', startedAt: null })
  })
})
