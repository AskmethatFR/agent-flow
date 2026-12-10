import { isPmRole, namesScopeWriter, scopeRefusal as refusalText } from '@agent-flow/capture-shared/scope-write'
import type { Invoker } from '@agent-flow/capture-shared/scope-write'

// The rule is capture-shared's (scope-rule.ts); this guard reads the Claude Code PreToolUse payload only.
export const scopeRefusal = `${refusalText}\n`

// What the hook does with a call: refuse it, or let it run and mark the invoker; undefined for any other call.
export type ScopeDecision = { readonly refusal: string } | { readonly invoker: Invoker } | undefined

const refused = { refusal: scopeRefusal }

// The event, or null when the input is no JSON object.
const parse = (input: string): object | null => {
  try {
    const payload: unknown = JSON.parse(input)
    return typeof payload === 'object' ? payload : null
  } catch {
    return null
  }
}

const field = (source: object, key: string): unknown => Reflect.get(source, key)

// The main session's events carry neither agent_type nor agent_id (verified-facts.md, #125 n2).
const invokerOf = (payload: object): Invoker | undefined => {
  if (!Object.hasOwn(payload, 'agent_type') && !Object.hasOwn(payload, 'agent_id')) return 'main'
  return isPmRole(field(payload, 'agent_type')) ? 'pm' : undefined
}

// A PreToolUse Bash event that runs the writer is refused from any session but a host-observed pm or the main
// session, and otherwise names its invoker (#224). Input the guard cannot read is refused whenever it names the
// writer: it cannot tell who runs it.
export const scopeDecisionOf = (input: string): ScopeDecision => {
  const payload = parse(input)
  if (payload === null) return namesScopeWriter(input) ? refused : undefined
  if (field(payload, 'hook_event_name') !== 'PreToolUse' || field(payload, 'tool_name') !== 'Bash') return undefined
  // Only the command runs: a description naming the writer is no run. A command that is no string is a shape the
  // guard cannot read, so the whole tool input is searched and the guard fails closed.
  const toolInput = field(payload, 'tool_input')
  const command = typeof toolInput === 'object' && toolInput !== null ? field(toolInput, 'command') : undefined
  const text = typeof command === 'string' ? command : JSON.stringify(toolInput ?? null)
  if (!namesScopeWriter(text)) return undefined
  const invoker = invokerOf(payload)
  return invoker === undefined ? refused : { invoker }
}
