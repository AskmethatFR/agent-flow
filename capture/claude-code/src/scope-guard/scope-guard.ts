const writer = 'agent-flow-scope'

export const scopeRefusal = 'agent-flow: agent-flow-scope refused: the host observes no pm role and no main session\n'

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

// Quotes and backslashes are taken out first, so `agent-flow-'scope'` still names the writer. A glob, a variable
// or a decoded string still hides it: the guard makes the drift visible, it does not resist a hostile agent (Q1).
const namesWriter = (text: string): boolean => text.replace(/['"\\]/g, '').includes(writer)

// Ruling Q6 (docs/technical/design/drift-detection.md): only a host-observed pm (a bare role id or the
// agentic-team: prefix, ruling G2) or the main session, whose events carry neither agent_type nor agent_id
// (verified-facts.md, #125 n2), may run the writer. The invoker is what the hook hands over to the run (#224).
const invokerOf = (payload: object): 'pm' | 'main' | undefined => {
  if (!Object.hasOwn(payload, 'agent_type') && !Object.hasOwn(payload, 'agent_id')) return 'main'
  const agentType = field(payload, 'agent_type')
  return agentType === 'pm' || agentType === 'agentic-team:pm' ? 'pm' : undefined
}

// The payload of a PreToolUse Bash event whose command runs the writer, null for input that is no JSON object and
// names the writer, undefined for anything else.
const writerCallOf = (input: string): object | null | undefined => {
  const payload = parse(input)
  if (payload === null) return namesWriter(input) ? null : undefined
  if (field(payload, 'hook_event_name') !== 'PreToolUse' || field(payload, 'tool_name') !== 'Bash') return undefined
  // Only the command runs: a description naming the writer is no run. A command that is no string is a shape the
  // guard cannot read, so the whole tool input is searched and the guard fails closed.
  const toolInput = field(payload, 'tool_input')
  const command = typeof toolInput === 'object' && toolInput !== null ? field(toolInput, 'command') : undefined
  const text = typeof command === 'string' ? command : JSON.stringify(toolInput ?? null)
  return namesWriter(text) ? payload : undefined
}

// The refusal for a PreToolUse Bash event that runs the writer from any other session, or undefined.
// Input the guard cannot read is refused whenever it names the writer: it cannot tell who runs it.
export const scopeRefusalOf = (input: string): string | undefined => {
  const call = writerCallOf(input)
  return call === null || (call !== undefined && invokerOf(call) === undefined) ? scopeRefusal : undefined
}

// The invoker of a writer run the guard allows, which the hook marks in host state for the run to record.
export const scopeInvokerOf = (input: string): 'pm' | 'main' | undefined => {
  const call = writerCallOf(input)
  return call ? invokerOf(call) : undefined
}
