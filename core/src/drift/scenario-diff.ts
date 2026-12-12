import { MAX_TEXT_LENGTH } from '../contracts/contract-error'
import type { ContractError } from '../contracts/contract-error'
import type { DriftCandidate } from './drift-candidate'
import { GIT_CHANGES_FILE } from './out-of-scope'

// The longest .feature diff read: the daemon's buffer for git's output (design section 6).
export const MAX_FEATURE_DIFF_LENGTH = MAX_TEXT_LENGTH

export type ScenarioDrift = { readonly candidates: readonly DriftCandidate[]; readonly errors: readonly ContractError[] }

// One .feature file of the diff, both sides rebuilt from its hunk, which holds the whole file as context.
type FileSides = { readonly path: string; readonly old: readonly string[]; readonly now: readonly string[] }

// A Background or a Rule ends the scenario above it; it carries no @scenario: tag, so it is no scenario.
const blockKeyword = /^(?:Scenario|Scenario Outline|Scenario Template|Example|Background|Rule):/

const scenarioTag = '@scenario:'

// git starts each line of a hunk with a mark (' ', '+', '-' or '\'), so no line of a file's text can open a file of
// the diff or come before its +++ header. A file with no hunk (binary, mode change only, empty new file) has no such
// header: it is null, never read as no change.
const fileOf = (chunk: string): (FileSides | null)[] => {
  if (chunk === '') return []
  const lines = chunk.split('\n')
  const header = lines.find((line) => line.startsWith('+++ '))
  if (header === undefined) return [null]
  // git ends the header with a tab when the path holds a space, and quotes a path holding a tab. shortcut: a path git
  // quotes (a quote, a backslash or a control byte in it) keeps its quotes and b/ prefix; unquote it if such feature
  // paths turn up.
  const named = header.slice('+++ '.length).replace('\t', '')
  // git names a deleted file's new side /dev/null: its scenarios belong to the real path of the --- line, and each
  // header carries one side prefix only — b/ on the new side, a/ on the removed one, so a path holding b/ is stripped
  // once, never twice.
  const raw = named === '/dev/null' ? removedPathOf(lines) : named
  if (raw === null) return [null]
  const prefix = named === '/dev/null' ? 'a/' : 'b/'
  const path = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  // git's "\ No newline at end of file" marker is a line of neither side. The header lines land before the first
  // scenario, and a hunk header reads as a tag line with no @scenario: tag on both sides: neither changes a scenario.
  const text = lines.filter((line) => !line.startsWith('\\'))
  return [
    {
      path,
      old: text.filter((line) => !line.startsWith('+')).map((line) => line.slice(1)),
      now: text.filter((line) => !line.startsWith('-')).map((line) => line.slice(1)),
    },
  ]
}

// The raw path of the --- line of a deleted file, its one prefix strip left to fileOf; a chunk with no such line is
// unreadable, never /dev/null.
const removedPathOf = (lines: readonly string[]): string | null => {
  const removed = lines.find((line) => line.startsWith('--- '))
  return removed === undefined ? null : removed.slice('--- '.length).replace('\t', '')
}

const filesOf = (diff: string): (FileSides | null)[] => diff.split(/^diff --git /m).flatMap(fileOf)

// The id the @scenario: tag of a tag line names, if it holds one.
const scenarioIdOf = (tags: string): string | undefined =>
  tags.split(/\s/).find((tag) => tag.startsWith(scenarioTag))?.slice(scenarioTag.length)

// @wip is one tag among others on a tag line (S4).
const wipTag = '@wip'

// A tag line keeps the pending id when it names none, and marks @wip as one tag among others.
const tagLineOf = (tags: string, pending: string | null, wip: boolean) => ({
  pending: scenarioIdOf(tags) ?? pending,
  wip: wip || tags.split(/\s/).includes(wipTag),
})

// A scenario read from one side: its body, and whether its tag lines carry @wip.
type ScenarioRecord = { readonly body: string | symbol; readonly wip: boolean }

// A line that carries no meaning in a scenario body: a blank line, or a '#' comment line. Appending a scenario after
// the last one adds a blank line to its body; a comment above a scenario would change the body of the one before it.
const meaningless = (text: string): boolean => text === '' || text.startsWith('#')

// The body and the @wip flag of each scenario that carries an @scenario: tag, keyed by that id: the lines after its
// keyword line up to the next keyword.
const scenariosOf = (lines: readonly string[]): Map<string, ScenarioRecord> => {
  const scenarios: [string, string[], boolean][] = []
  let pending: string | null = null
  let body: string[] | null = null
  let wip = false
  for (const line of lines) {
    const text = line.trim()
    if (text.startsWith('@')) {
      const tag = tagLineOf(text, pending, wip)
      pending = tag.pending
      wip = tag.wip
    } else if (blockKeyword.test(text)) {
      body = null
      if (pending !== null) {
        body = []
        scenarios.push([pending, body, wip])
      }
      pending = null
      wip = false
    } else if (!meaningless(text)) {
      // A step's indentation carries no meaning either, so a body holds its lines trimmed (S19).
      body?.push(text)
    }
  }
  return keyedOf(scenarios)
}

// A repeated id keys a fresh symbol, which equals no body: it is listed, never last-wins.
const keyedOf = (scenarios: readonly [string, readonly string[], boolean][]): Map<string, ScenarioRecord> => {
  const records = new Map<string, ScenarioRecord>()
  for (const [id, lines, wip] of scenarios) {
    const known = records.get(id)
    records.set(id, known === undefined ? { body: lines.join('\n'), wip } : { body: Symbol(id), wip: known.wip || wip })
  }
  return records
}

const candidateOf = (path: string, id: string, reason: string): DriftCandidate => ({
  kind: 'out_of_spec',
  // A path holds no NUL, so the subject names one scenario of one file.
  subject: `${path}\0${id}`,
  location: null,
  step: null,
  text: `${path}, scenario ${id}: ${reason}`,
})

// One .feature file of the diff with both sides read into their scenarios, keyed by id.
type ParsedFile = {
  readonly path: string
  readonly before: Map<string, ScenarioRecord>
  readonly after: Map<string, ScenarioRecord>
}

// The new side of every file of the diff. A scenario that left its file moved (S2's move row) only when another file's
// new side holds the same id and an equal body: ids are unique only within a feature file, so an unrelated scenario
// sharing the id, or a moved copy whose steps changed, is no move — the scenario it left was deleted.
type NewSides = readonly Map<string, ScenarioRecord>[]

const movedOf = (id: string, record: ScenarioRecord, newSides: NewSides): boolean =>
  newSides.some((after) => after.get(id)?.body === record.body)

// The out_of_spec item a base-side scenario's drift names, or null when it keeps its meaning. The @wip flip is the
// more meaningful drift, so a scenario disabled while a step also changed lists as disabled, not changed (S4 over S18).
const itemOf = (
  path: string,
  id: string,
  record: ScenarioRecord,
  current: ScenarioRecord | undefined,
  newSides: NewSides,
): DriftCandidate | null => {
  if (current === undefined) return movedOf(id, record, newSides) ? null : candidateOf(path, id, 'was deleted')
  if (!record.wip && current.wip) return candidateOf(path, id, 'was disabled')
  return record.body !== current.body ? candidateOf(path, id, 'a step changed') : null
}

const candidatesOf = (parsed: readonly ParsedFile[], newSides: NewSides): DriftCandidate[] =>
  parsed.flatMap(({ path, before, after }) =>
    [...before].flatMap(([id, record]) => {
      const item = itemOf(path, id, record, after.get(id), newSides)
      return item === null ? [] : [item]
    }),
  )

// A scenario present on both sides whose body differs is an issue-level out_of_spec item (design section 1, S18);
// one gone from the new side was deleted (S3); one newly tagged @wip was disabled (S4). The error names no path. One
// pass over a bounded text: the parse is linear in the diff's length.
export const scenarioDriftOf = (diff = ''): ScenarioDrift => {
  if (diff.length > MAX_FEATURE_DIFF_LENGTH) {
    const message = `the .feature diff is longer than ${MAX_FEATURE_DIFF_LENGTH} characters, so no changed scenario is read`
    return { candidates: [], errors: [{ file: GIT_CHANGES_FILE, location: null, field: null, message }] }
  }
  const files = filesOf(diff)
  const read = files.filter((file) => file !== null)
  const message = 'a .feature file of the diff shows no text, so its scenarios are not read'
  const parsed: ParsedFile[] = read.map(({ path, old, now }) => ({ path, before: scenariosOf(old), after: scenariosOf(now) }))
  return {
    candidates: candidatesOf(parsed, parsed.map(({ after }) => after)),
    errors: read.length === files.length ? [] : [{ file: GIT_CHANGES_FILE, location: null, field: null, message }],
  }
}
