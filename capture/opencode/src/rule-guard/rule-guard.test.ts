import { describe, expect, it } from 'vitest'
import { createRuleGuardPlugin, scopeRefusal } from './rule-guard'

const message =
  'agent-flow: AGENT_FLOW_HOME must name the Agent Flow checkout that holds this guard; the rule guard refused to activate\n'

const checkout = '/work/agent-flow'

// The host gave no tool hook: the scope guard cannot see a call (#223).
const inert = 'agent-flow: the host gives the rule guard no tool hook; the scope guard is inert\n'

const disk: Record<string, string> = {
  [checkout]: '/real/agent-flow',
  '/links/to-checkout': '/real/agent-flow',
  '/work/other-checkout': '/real/other',
  '': '/real/agent-flow',
  'relative/checkout': '/real/agent-flow',
}

const guardFor = (home: string | undefined, resolvable: Record<string, string> = disk) => {
  const events: string[] = []
  const plugin = createRuleGuardPlugin({
    home,
    checkout,
    resolve: (path) => resolvable[path],
    report: (text) => void events.push(`report:${text}`),
    exit: (code) => {
      events.push(`exit:${code}`)
      return undefined as never
    },
  })
  return { plugin, events }
}

describe('rule guard', () => {
  it.each([
    ['unset', undefined, disk],
    ['empty', '', disk],
    ['another checkout', '/work/other-checkout', disk],
    ['a path that does not resolve', '/nowhere', disk],
    ['unresolvable on both sides', '/nowhere', {}],
    ['relative', 'relative/checkout', disk],
  ])('reports once, then exits with code 1, when AGENT_FLOW_HOME is %s', async (_state, home, resolvable) => {
    const { plugin, events } = guardFor(home, resolvable)
    await expect(plugin.setup()).rejects.toThrow(new Error(message))
    expect(events).toEqual([`report:${message}`, 'exit:1'])
  })

  it.each([
    ['exactly', checkout],
    ['through a symlink', '/links/to-checkout'],
  ])('starts without exiting when AGENT_FLOW_HOME names the checkout %s', async (_reference, home) => {
    const { plugin, events } = guardFor(home)
    expect(plugin.id).toBe('agent-flow.rule-guard')
    await expect(plugin.setup()).resolves.toBeUndefined()
    expect(events).toEqual([`report:${inert}`])
  })
})

type Callback = (event: unknown) => unknown

// The bus announces each session with session.created; a subagent's session carries its parent (OC:52).
const created = (sessionID: string, agent: unknown, parentID?: unknown) => ({
  type: 'session.created',
  data: { sessionID, agent, title: 'work', ...(parentID === undefined ? {} : { parentID }) },
})

const child = (agent: unknown) => created('ses_child', agent, 'ses_main')

// A host stream stays open while the host runs; ends and fails describe one that stopped.
type Stream = { readonly events: readonly unknown[]; readonly fails?: boolean; readonly ends?: boolean } | 'none'

const guardedHooks = async (stream: Stream, home: string | undefined = checkout) => {
  const hooks: { name: string; callback: Callback }[] = []
  const { plugin, events } = guardFor(home)
  const event =
    stream === 'none'
      ? undefined
      : {
          subscribe: async function* () {
            yield* stream.events
            if (stream.fails === true) throw new Error('the stream broke')
            if (stream.ends !== true) await new Promise(() => {})
          },
        }
  const setup = plugin.setup({ tool: { hook: (name: string, callback: Callback) => void hooks.push({ name, callback }) }, event })
  return { hooks, events, setup }
}

const executeBefore = async (stream: Stream): Promise<Callback> => {
  const { hooks, setup } = await guardedHooks(stream)
  await setup
  await new Promise((resolve) => setImmediate(resolve))
  return hooks.find((hook) => hook.name === 'execute.before')?.callback ?? (() => undefined)
}

const writerRun = (sessionID = 'ses_child', command: unknown = 'node bin/agent-flow-scope.mjs /work/tree', tool = 'bash') => ({
  tool,
  sessionID,
  input: { command, description: 'Write the scope' },
})

const outcomeOf = async (stream: Stream, call: unknown): Promise<string> => {
  const before = await executeBefore(stream)
  try {
    await before(call)
    return 'allowed'
  } catch (error) {
    return (error as Error).message
  }
}

describe('rule guard on agent-flow-scope', () => {
  it('names the refusal', () => {
    expect(scopeRefusal).toBe('agent-flow: agent-flow-scope refused: the host observes no pm role and no main session')
  })

  it('registers exactly one tool hook, execute.before', async () => {
    const { hooks, setup } = await guardedHooks({ events: [] })
    await expect(setup).resolves.toBeUndefined()
    expect(hooks.map((hook) => hook.name)).toEqual(['execute.before'])
  })

  it.each([
    ['no tool registrar', {}],
    ['a null tool registrar', { tool: null }],
    ['a registrar with no hook function', { tool: { hook: 'execute.before' } }],
  ])('starts with %s, warning once that the scope guard is inert, without exiting', async (_case, ctx) => {
    const { plugin, events } = guardFor(checkout)
    await expect(plugin.setup(ctx)).resolves.toBeUndefined()
    expect(events).toEqual([`report:${inert}`])
  })

  it('registers no hook when AGENT_FLOW_HOME does not name the checkout', async () => {
    const { hooks, setup, events } = await guardedHooks({ events: [] }, '/nowhere')
    await expect(setup).rejects.toThrow(new Error(message))
    expect(hooks).toEqual([])
    expect(events).toEqual([`report:${message}`, 'exit:1'])
  })

  it.each([
    ['dev-junior', 'dev-junior'],
    ['agentic-team:architect', 'agentic-team:architect'],
    ['a name that only starts with pm', 'pmx'],
    ['pm under another prefix', 'other:pm'],
    ['a non-string agent', 7],
  ])('refuses a writer run from a subagent session of %s', async (_who, agent) => {
    expect(await outcomeOf({ events: [created('ses_main', 'build'), child(agent)] }, writerRun())).toBe(scopeRefusal)
  })

  it.each([
    ['a subagent session of pm', [child('pm')], 'ses_child'],
    ['a subagent session of agentic-team:pm', [child('agentic-team:pm')], 'ses_child'],
    ['the main session, which has no parent', [created('ses_main', 'build'), child('dev-junior')], 'ses_main'],
    ['the main session, whose null parent is none', [created('ses_main', 'build', null)], 'ses_main'],
    ['a session created before the guard, the main one', [child('dev-junior')], 'ses_earlier'],
  ])('allows a writer run from %s', async (_who, events, sessionID) => {
    expect(await outcomeOf({ events }, writerRun(sessionID))).toBe('allowed')
  })

  it.each([
    ['a quoted', `node bin/agent-flow-'scope'.mjs /work/tree`],
    ['a backslashed', 'node bin/agent-flow-sco\\pe.mjs /work/tree'],
    ['a non-string', ['node', 'bin/agent-flow-scope.mjs']],
  ])('refuses %s writer run from a subagent session', async (_form, command) => {
    expect(await outcomeOf({ events: [child('dev-junior')] }, writerRun('ses_child', command))).toBe(scopeRefusal)
  })

  it.each([
    ['a command that does not run the writer', writerRun('ses_child', 'npx vitest run')],
    ['a tool other than bash', writerRun('ses_child', 'agent-flow-scope', 'read')],
    ['a call with no input', { tool: 'bash', sessionID: 'ses_child' }],
    ['a call with a null input', { tool: 'bash', sessionID: 'ses_child', input: null }],
    [
      'a call whose description alone names the writer',
      { tool: 'bash', sessionID: 'ses_child', input: { command: 'npx vitest run', description: 'grep agent-flow-scope' } },
    ],
    ['a call that is no object', null],
  ])('lets a subagent session through on %s', async (_case, call) => {
    expect(await outcomeOf({ events: [child('dev-junior')] }, call)).toBe('allowed')
  })

  it('reads only session.created events, and skips bus events that are no object', async () => {
    const updated = { ...child('dev-junior'), type: 'session.updated' }
    expect(await outcomeOf({ events: [null, 'text', { type: 'session.created' }, updated] }, writerRun())).toBe('allowed')
  })

  it.each<[string, Stream, string]>([
    ['the host gives no event stream', 'none', 'ses_main'],
    ['the event stream broke', { events: [child('pm')], fails: true }, 'ses_child'],
    ['the event stream broke, for the main session', { events: [], fails: true }, 'ses_main'],
    ['the event stream ended', { events: [child('pm')], ends: true }, 'ses_child'],
    ['the event stream ended, for a session created after it', { events: [], ends: true }, 'ses_later'],
  ])('refuses every writer run when %s: no session can be observed', async (_case, stream, sessionID) => {
    expect(await outcomeOf(stream, writerRun(sessionID))).toBe(scopeRefusal)
  })
})
