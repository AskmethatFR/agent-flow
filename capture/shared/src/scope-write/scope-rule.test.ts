import { describe, expect, it } from 'vitest'
import { isPmRole, namesScopeWriter, scopeRefusal } from './index'

// #208 F2: the rule both host guards apply (Claude Code scope guard, OpenCode rule guard), stated once.
describe('scope rule', () => {
  it('names the refusal', () => {
    expect(scopeRefusal).toBe('agent-flow: agent-flow-scope refused: the host observes no pm role and no main session')
  })

  it.each([
    ['a plain run', 'node bin/agent-flow-scope.mjs /work/tree', true],
    ['a single-quoted name', `node bin/agent-flow-'scope'.mjs`, true],
    ['a double-quoted name', 'node bin/"agent-flow-scope".mjs', true],
    ['a backslashed name', 'node bin/agent-flow-sco\\pe.mjs', true],
    ['another command', 'npx vitest run', false],
    ['another writer', 'node bin/agent-flow-plan.mjs', false],
    ['a name cut by a space', 'agent-flow- scope', false],
  ])('judges whether %s names the writer', (_case, text, expected) => {
    expect(namesScopeWriter(text)).toBe(expected)
  })

  it.each([
    ['pm', true],
    ['agentic-team:pm', true],
    ['other:pm', false],
    ['agentic-team:pmx', false],
    ['agentic-team:qa', false],
    ['architect', false],
    [42, false],
    [null, false],
    [undefined, false],
  ])('judges whether the agent type %j is a host-observed pm', (agentType, expected) => {
    expect(isPmRole(agentType)).toBe(expected)
  })
})
