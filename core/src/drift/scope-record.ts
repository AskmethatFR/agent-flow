import type { ContractError } from '../contracts/contract-error'
import { readJsonl } from '../contracts/jsonl'
import type { JsonlContract, LocatedRecord } from '../contracts/jsonl'
import { validateScope } from '../contracts/scope'
import { unavailableErrors } from '../snapshot/agent-flow-file'
import type { AgentFlowFile } from '../snapshot/agent-flow-file'

// What the detector trusts of the writer runs in host state (scope-runs.md): the first run's base, an ancestry
// anchor only, and the target ref and scope entries of the last run.
export type ScopeRecord = { readonly base: string; readonly target: string; readonly paths: readonly string[] }

export type ScopeRecordRead = { readonly record: ScopeRecord | null; readonly errors: readonly ContractError[] }

type ScopeRun = { readonly base: string; readonly target: string; readonly scope: string }

// Each line is validated again before it is trusted (scope-runs.md, Consequences): the base is only hex, and the
// target is a remote-tracking ref of origin under the writer's branch filter, so neither can read as a git option.
const scopeRunsContract: JsonlContract = {
  file: 'scope-runs',
  schema: {
    type: 'object',
    required: ['at', 'invoker', 'base', 'target', 'scope'],
    additionalProperties: false,
    properties: {
      at: { type: 'string' },
      invoker: { enum: ['pm', 'main'] },
      base: { type: 'string', pattern: '^(?:[0-9a-f]{40}|[0-9a-f]{64})$' },
      target: { type: 'string', pattern: '^origin/(?!.*\\.\\.)(?!.*\\.lock$)\\w[\\w./-]*(?<!/)$' },
      scope: { type: 'string' },
    },
  },
  // The shortest line the writer appends: an empty at, a 40-digit base, the target origin/a and an empty scope.
  minimumRecordLength: 136,
  recordRule: (run) =>
    validateScope((run as ScopeRun).scope).accepted ? undefined : { path: ['scope'], message: 'is not a valid scope.json' },
}

export const scopeRecordOf = (file: AgentFlowFile): ScopeRecordRead => {
  if (typeof file !== 'string') return { record: null, errors: unavailableErrors(scopeRunsContract.file, file) }
  const { records, errors } = readJsonl(scopeRunsContract, file)
  if (errors.length > 0 || records.length === 0) return { record: null, errors }
  const first = (records[0] as LocatedRecord).record as ScopeRun
  const last = (records.at(-1) as LocatedRecord).record as ScopeRun
  const { paths } = JSON.parse(last.scope) as { paths: string[] }
  return { record: { base: first.base, target: last.target, paths }, errors: [] }
}
