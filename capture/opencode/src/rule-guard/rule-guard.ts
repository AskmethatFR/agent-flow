import { isAbsolute } from 'node:path'

export type RuleGuardOptions = {
  readonly home: string | undefined
  readonly checkout: string
  readonly resolve: (path: string) => string | undefined
  readonly report: (text: string) => void
  readonly exit: (code: number) => never
}

const refusal =
  'agent-flow: AGENT_FLOW_HOME must name the Agent Flow checkout that holds this guard; the rule guard refused to activate\n'

export type CheckoutHome = Pick<RuleGuardOptions, 'home' | 'checkout' | 'resolve'>

export const namesCheckout = ({ home, checkout, resolve }: CheckoutHome): boolean => {
  if (!home || !isAbsolute(home)) return false
  const resolved = resolve(home)
  return resolved !== undefined && resolved === resolve(checkout)
}

export const scopeRefusal = 'agent-flow: agent-flow-scope refused: the host observes no pm role and no main session'

// Warned, never fatal: the rules still load, only the scope guard cannot see a call.
const inert = 'agent-flow: the host gives the rule guard no tool hook; the scope guard is inert\n'

export type RuleGuardContext =
  | { readonly tool?: { readonly hook?: unknown } | null; readonly event?: { readonly subscribe?: unknown } | null }
  | null
  | undefined

const asObject = (value: unknown): object => (typeof value === 'object' && value !== null ? value : {})

const field = (source: object, key: string): unknown => Reflect.get(source, key)

// Quotes and backslashes are taken out first, so `agent-flow-'scope'` still names the writer. A glob, a variable
// or a decoded string still hides it: the guard makes the drift visible, it does not resist a hostile agent (Q1).
// Only the command runs: a description naming the writer is no run. A command that is no string is a shape the
// guard cannot read, so the whole input is searched and the guard fails closed.
const namesWriter = (input: unknown): boolean => {
  const command = typeof input === 'object' && input !== null ? field(input, 'command') : undefined
  const text = typeof command === 'string' ? command : JSON.stringify(input ?? null)
  return text.replace(/['"\\]/g, '').includes('agent-flow-scope')
}

const isPm = (agent: unknown): boolean => agent === 'pm' || agent === 'agentic-team:pm'

// Ruling Q6 (docs/technical/design/drift-detection.md): only a host-observed pm or the main session may run the
// writer. A tool call names its session only; the bus names each session's agent and parent at session.created
// (OC:52). A subagent session is created after the guard starts, so a session the guard never saw created is
// the main one (a limit: drift-detection.md, Q6); with no stream, or once it ended or broke, no session is
// observed and every writer run is refused.
const guardScopeRuns = (events: unknown, hook: (name: string, callback: (event: unknown) => void) => unknown) => {
  const subagents = new Map<unknown, unknown>()
  let observed = true
  // A missing event bus, or one with no subscribe, throws here at once, before any tool call: it is a broken stream.
  void (async () => {
    try {
      for await (const event of (events as { subscribe: () => AsyncIterable<unknown> }).subscribe()) {
        const data = asObject(field(asObject(event), 'data'))
        if (field(asObject(event), 'type') === 'session.created' && typeof field(data, 'parentID') === 'string')
          subagents.set(field(data, 'sessionID'), field(data, 'agent'))
      }
    } catch {
      // A broken stream is an ended one; caught so the detached loop never rejects unhandled.
    } finally {
      observed = false
    }
  })()
  return hook('execute.before', (event: unknown): void => {
    const call = asObject(event)
    if (field(call, 'tool') !== 'bash' || !namesWriter(field(call, 'input'))) return
    const session = field(call, 'sessionID')
    if (observed && (!subagents.has(session) || isPm(subagents.get(session)))) return
    throw new Error(scopeRefusal)
  })
}

export function createRuleGuardPlugin(options: RuleGuardOptions) {
  return {
    id: 'agent-flow.rule-guard',
    async setup(ctx?: RuleGuardContext): Promise<undefined> {
      if (!namesCheckout(options)) {
        options.report(refusal)
        options.exit(1)
        throw new Error(refusal)
      }
      if (typeof ctx?.tool?.hook === 'function') await guardScopeRuns(ctx.event, ctx.tool.hook.bind(ctx.tool))
      else options.report(inert)
      return undefined
    },
  }
}
