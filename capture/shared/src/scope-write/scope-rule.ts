import { hostRoleOf } from '../fact-append/fact-append'

// The rule both host guards apply to agent-flow-scope (the Claude Code scope guard, the OpenCode rule guard); each
// guard only reads its host's payload. Ruling Q6 (docs/technical/design/drift-detection.md).
export const scopeRefusal = 'agent-flow: agent-flow-scope refused: the host observes no pm role and no main session'

// Quotes and backslashes are taken out first, so `agent-flow-'scope'` still names the writer. A glob, a variable
// or a decoded string still hides it: the guard makes the drift visible, it does not resist a hostile agent (Q1).
export const namesScopeWriter = (text: string): boolean => text.replace(/['"\\]/g, '').includes('agent-flow-scope')

// A host-observed pm: a bare role id or one with the agentic-team: prefix (ruling G2, verified-facts.md S13).
export const isPmRole = (agentType: unknown): boolean => hostRoleOf(agentType) === 'pm'
