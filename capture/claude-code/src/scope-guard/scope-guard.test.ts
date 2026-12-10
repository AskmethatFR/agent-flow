import { describe, expect, it } from 'vitest'
import { scopeInvokerOf, scopeRefusal, scopeRefusalOf } from './scope-guard'

const writerRun = 'node /opt/agent-flow/capture/shared/bin/agent-flow-scope.mjs /work/tree'

// A subagent's tool event carries agent_id and agent_type; the main session's carries neither (#125, n2 and n11).
const preToolUse = (identity: Record<string, unknown>, command: unknown = writerRun, rest: Record<string, unknown> = {}) =>
  JSON.stringify({
    hook_event_name: 'PreToolUse',
    cwd: '/work/tree',
    tool_name: 'Bash',
    tool_input: { command, description: 'Write the scope' },
    tool_use_id: 'toolu_01',
    ...identity,
    ...rest,
  })

const subagent = (agentType: unknown) => ({ agent_id: 'a1', agent_type: agentType })

// A PreToolUse Bash event of an implementing agent with this tool_input.
const toolInputOf = (toolInput: Record<string, unknown>) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: toolInput, ...subagent('agentic-team:dev-mid') })

describe('scope guard', () => {
  it('names the refusal', () => {
    expect(scopeRefusal).toBe('agent-flow: agent-flow-scope refused: the host observes no pm role and no main session\n')
  })

  it.each([
    ['agentic-team:dev-mid', subagent('agentic-team:dev-mid')],
    ['agentic-team:dev-senior', subagent('agentic-team:dev-senior')],
    ['agentic-team:dev-junior', subagent('agentic-team:dev-junior')],
    ['agentic-team:architect', subagent('agentic-team:architect')],
    ['a bare architect', subagent('architect')],
    ['pm under another prefix', subagent('other:pm')],
    ['a name that only starts with pm', subagent('agentic-team:pmx')],
    ['a non-string agent type', subagent(42)],
    ['a null agent type', subagent(null)],
    ['an agent id without an agent type', { agent_id: 'a1' }],
    ['an agent type without an agent id', { agent_type: 'agentic-team:qa' }],
  ])('refuses a writer run from %s', (_who, identity) => {
    expect(scopeRefusalOf(preToolUse(identity))).toBe(scopeRefusal)
  })

  it.each([
    ['agentic-team:pm', subagent('agentic-team:pm')],
    ['a bare pm', subagent('pm')],
    ['the main session', {}],
  ])('allows a writer run from %s', (_who, identity) => {
    expect(scopeRefusalOf(preToolUse(identity))).toBeUndefined()
  })

  it.each([
    ['quoted', `node bin/agent-flow-'scope'.mjs /work/tree`],
    ['double quoted', 'node bin/"agent-flow-scope".mjs /work/tree'],
    ['backslashed', 'node bin/agent-flow-sco\\pe.mjs /work/tree'],
    ['non-string', ['node', 'bin/agent-flow-scope.mjs']],
  ])('refuses a %s writer run from an implementing agent', (_form, command) => {
    expect(scopeRefusalOf(preToolUse(subagent('agentic-team:dev-mid'), command))).toBe(scopeRefusal)
  })

  it('reads the command after JSON unescaping', () => {
    const escaped = preToolUse(subagent('agentic-team:dev-mid'), 'agent-flow-SCOPE').replace('SCOPE', '\\u0073cope')
    expect(scopeRefusalOf(escaped)).toBe(scopeRefusal)
  })

  it.each([
    ['a command that does not run the writer', preToolUse(subagent('agentic-team:dev-mid'), 'npx vitest run')],
    ['a tool other than Bash', preToolUse(subagent('agentic-team:dev-mid'), writerRun, { tool_name: 'Read' })],
    ['a PostToolUse', preToolUse(subagent('agentic-team:dev-mid'), writerRun, { hook_event_name: 'PostToolUse' })],
    ['an event with no tool input', JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', ...subagent('qa') })],
    ['input that is not JSON and does not name the writer', '{"tool_name":'],
    ['JSON that is no object', '"agent-flow"'],
    ['JSON null', 'null'],
    ['a null tool input', JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: null, ...subagent('qa') })],
    ['a description that names the writer', toolInputOf({ command: 'npx vitest run', description: 'grep agent-flow-scope' })],
    [
      'another tool input field that names the writer',
      toolInputOf({ command: 'git status', note: 'git add capture/shared/bin/agent-flow-scope.mjs' }),
    ],
  ])('lets through %s', (_case, input) => {
    expect(scopeRefusalOf(input)).toBeUndefined()
  })

  it.each([
    ['grep agent-flow-scope docs', 'Search the docs'],
    ['git add capture/shared/bin/agent-flow-scope.mjs', 'Stage a file'],
  ])('refuses the command %s, which names the writer, whatever its description', (command, description) => {
    expect(scopeRefusalOf(toolInputOf({ command, description }))).toBe(scopeRefusal)
  })

  it.each([
    ['cut JSON', preToolUse(subagent('agentic-team:dev-mid')).slice(0, -10)],
    ['cut JSON from the main session', preToolUse({}).slice(0, -10)],
    ['JSON that is no object', '"agent-flow-scope"'],
  ])('refuses %s that names the writer', (_case, input) => {
    expect(scopeRefusalOf(input)).toBe(scopeRefusal)
  })
})

// #224: the invoker the hook hands over to the writer run, through a host-state mark.
describe('scope invoker', () => {
  it.each([
    ['agentic-team:pm', subagent('agentic-team:pm'), 'pm'],
    ['a bare pm', subagent('pm'), 'pm'],
    ['the main session', {}, 'main'],
  ])('names the invoker of a writer run from %s', (_who, identity, invoker) => {
    expect(scopeInvokerOf(preToolUse(identity))).toBe(invoker)
  })

  it.each([
    ['an implementing agent', preToolUse(subagent('agentic-team:dev-mid'))],
    ['an agent id without an agent type', preToolUse({ agent_id: 'a1' })],
    ['a pm command that does not run the writer', preToolUse(subagent('agentic-team:pm'), 'npx vitest run')],
    ['a main session command that does not run the writer', preToolUse({}, 'git status')],
    ['a description that names the writer', JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls', description: 'agent-flow-scope' } })],
    ['a tool other than Bash', preToolUse({}, writerRun, { tool_name: 'Read' })],
    ['a PostToolUse', preToolUse({}, writerRun, { hook_event_name: 'PostToolUse' })],
    ['cut JSON from the main session', preToolUse({}).slice(0, -10)],
    ['JSON that is no object', '"agent-flow-scope"'],
    ['JSON null', 'null'],
  ])('names no invoker for %s', (_case, input) => {
    expect(scopeInvokerOf(input)).toBeUndefined()
  })
})
