import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendFact } from '@agent-flow/capture-shared/fact-append'
import { markEnd, markStart, overlapOf } from '@agent-flow/capture-shared/run-registry'
import type { ObservedRun } from '@agent-flow/capture-shared/fact-append'
import { isCucumberCommand } from './cucumber-command'
import { isStrykerCommand } from './stryker-command'
import { isVitestCommand } from './vitest-command'

const asObject = (value: unknown): object => (typeof value === 'object' && value !== null ? value : {})

const field = (source: object, key: string): unknown => Reflect.get(source, key)

const parse = (input: string): object => {
  try {
    return asObject(JSON.parse(input))
  } catch {
    return {}
  }
}

// A PostToolUse that carries backgroundTaskId is a run moved to the background: it has not ended
// (docs/technical/decisions/evidence/verified-facts/capture-128/run.txt).
const isBackgrounded = (payload: object): boolean =>
  Object.hasOwn(asObject(field(payload, 'tool_response')), 'backgroundTaskId')

// The host delivers a passing run as PostToolUse and a failing one as PostToolUseFailure, which
// has no tool_response and carries is_interrupt.
const endedRun = (payload: object): boolean => {
  const event = field(payload, 'hook_event_name')
  if (event === 'PostToolUseFailure') return field(payload, 'is_interrupt') === false
  return (
    event === 'PostToolUse' &&
    field(asObject(field(payload, 'tool_response')), 'interrupted') === false &&
    !isBackgrounded(payload)
  )
}

// duration_ms is the length of the run: a safe non-negative integer, or the run is not observed.
const isDuration = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

// Scope (docs/technical/decisions/verified-facts.md): the event belongs to the worktree only when
// the realpath of its cwd is the realpath of the worktree root. A missing, relative or unresolvable
// cwd, or a subdirectory or another tree, is not that root. A project directory that does not
// resolve is no root either: the registry refuses it at the end mark, before this is asked.
const isElsewhere = (cwd: unknown, projectDir: string): boolean => {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return true
  try {
    return realpathSync(cwd) !== realpathSync(projectDir)
  } catch {
    return true
  }
}

// The command is the agent's text. Only a leading `AGENT_FLOW_ROLE=<id> ` is taken off it, once and
// never mid-command; what is left must still be the whole vitest grammar. The id is a word of
// letters, digits, `_` and `-` only: anything else (`;`, `&`, `|`, `>`, `$`, a quote...) is shell
// syntax the host ran, so it is no prefix and the command is refused whole. The id is returned as
// written: the appender keeps it only when it is a role id (docs verified-facts.md S12 (a)).
// No string guard: isVitestCommand refuses any non-string left in rest (an array that reads as a prefixed command is cut as an array, so it stays an array).
const leadingRole = (command: unknown): { statedRole: string | undefined; rest: unknown } => {
  const match = /^AGENT_FLOW_ROLE=([A-Za-z0-9_-]+) /.exec(String(command))
  return match === null ? { statedRole: undefined, rest: command } : { statedRole: match[1], rest: (command as string).slice(match[0].length) }
}

type Tool = ObservedRun['tool']

// The run forms that mark a start of each tool (SEC-F1, USER-R3 on #131): the tool's name, and the npm
// script that runs it (`npm test`, `npm run bdd`, `npm run mutation`), which writes the same fixed
// report path without naming the tool. A command that only names a tool's files (`ls reports/cucumber`) is no run.
// A form is a word held in the command's text, except one written `{ exact: … }`, which the command
// must be whole (SEC-F1 on #262): `npm test` is the bare script only — a command that merely holds its
// text (`echo npm test`, `npm test -- --watch`) is another command, not the npm script.
type RunForm = string | { readonly exact: string }

const registeredTools: readonly (readonly [Tool, readonly RunForm[]])[] = [
  ['vitest', ['vitest', { exact: 'npm test' }]],
  ['cucumber-js', ['cucumber-js', 'npm run bdd']],
  ['stryker', ['stryker', 'npm run mutation']],
]

const holdsRunForm = (command: string, forms: readonly RunForm[]): boolean =>
  forms.some((form) => (typeof form === 'string' ? command.includes(form) : command === form.exact))

// One start per tool the command mentions (QA-F3 on #131): a command that runs two tools blocks the
// runs of both. The first refusal stops the marking.
const markStarts = (home: string, worktree: string, run: string, tools: readonly Tool[], at: Date): ValidationResult => {
  for (const tool of tools) {
    const marked = markStart(home, worktree, run, tool, at)
    if (!marked.accepted) return marked
  }
  return { accepted: true }
}

// The tool is the one whose closed grammar the whole command matches, never a name the event gives.
const toolOf = (command: unknown): Tool | undefined => {
  if (isVitestCommand(command)) return 'vitest'
  if (isCucumberCommand(command)) return 'cucumber-js'
  return isStrykerCommand(command) ? 'stryker' : undefined
}

// home is the folder under which the capture host keeps its state (os.homedir() in the hook).
export function captureFact(
  input: string,
  projectDir: string | undefined,
  now: () => Date,
  home: string,
): ValidationResult | undefined {
  if (projectDir === undefined || projectDir === '' || input.length > MAX_TEXT_LENGTH) return undefined
  const payload = parse(input)
  if (field(payload, 'tool_name') !== 'Bash') return undefined
  const command = field(asObject(field(payload, 'tool_input')), 'command')
  const run = field(payload, 'tool_use_id')
  // Overlap (docs/technical/decisions/verified-facts.md S17): any Bash command that holds a run form
  // above is a run of the registry, in its grammar or not, so a run that cannot leave a fact still
  // blocks the others. Its end is marked at every PostToolUse or PostToolUseFailure,
  // an interrupted one included, but a run moved to the background has not ended.
  const mentioned =
    typeof command === 'string'
      ? registeredTools.filter(([, forms]) => holdsRunForm(command, forms)).map(([tool]) => tool)
      : []
  const registered = typeof run === 'string' && mentioned.length > 0 ? run : undefined
  const event = field(payload, 'hook_event_name')
  if (registered !== undefined && event === 'PreToolUse') return markStarts(home, projectDir, registered, mentioned, now())
  if (registered !== undefined && (event === 'PostToolUse' || event === 'PostToolUseFailure') && !isBackgrounded(payload)) {
    const marked = markEnd(home, projectDir, registered, now())
    if (!marked.accepted) return marked
  }
  const { statedRole, rest } = leadingRole(command)
  const tool = toolOf(rest)
  if (!endedRun(payload) || tool === undefined) return undefined
  if (isElsewhere(field(payload, 'cwd'), projectDir)) return undefined
  const durationMs = field(payload, 'duration_ms')
  if (!isDuration(durationMs)) return undefined
  // A run is the one its PreToolUse started: with no string tool_use_id there is no start to find,
  // and a string one that was never started is refused by the registry.
  if (typeof run !== 'string') return undefined
  const overlap = overlapOf(home, projectDir, run, tool, now())
  if (overlap !== undefined) return overlap
  return appendFact(
    projectDir,
    { agentType: field(payload, 'agent_type'), statedRole, tool, at: now().toISOString(), durationMs },
    home,
  )
}
