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

// A Feature line ends whatever preceded it: a tag line above it belongs to the feature, never to the first scenario,
// so it resets the pending id and the @wip flag (qa F4).
const featureKeyword = /^Feature:/

// A line that carries no meaning in a scenario body: a blank line, or a '#' comment line. Appending a scenario after
// the last one adds a blank line to its body; a comment above a scenario would change the body of the one before it.
const meaningless = (text: string): boolean => text === '' || text.startsWith('#')

// A line of a file: its text, and whether it is a docstring's content line (never a tag or a keyword).
type ReadLine = { readonly text: string; readonly doc: boolean }

const fenceDelimiters = ['"""', '```']

// The delimiter a line fences with when it opens a docstring or closes the open one: another delimiter inside a
// docstring is content (#259).
const fenceOf = (text: string, open: string | undefined): string | undefined => {
  const delimiter = text.slice(0, 3)
  return fenceDelimiters.includes(delimiter) && (open === undefined || delimiter === open) ? delimiter : undefined
}

// A docstring's lines keep their indentation relative to the fence, so a change to it is a change to the body (#259);
// every other line is trimmed, as its indentation carries no meaning (S19). A docstring the file never closes runs to
// its end.
const docstringsOf = (lines: readonly string[]): ReadLine[] => {
  // The delimiter of the open docstring, if any, and the indentation of its fence.
  let open: string | undefined
  let fenceIndent: number
  return lines.map((line) => {
    const text = line.trim()
    const fence = fenceOf(text, open)
    if (fence !== undefined) {
      open = open === undefined ? fence : undefined
      fenceIndent = line.search(/\S/)
      // Stryker disable next-line BooleanLiteral: equivalent, a fence line reads as text whether or not it is doc
      return { text, doc: false }
    }
    // A content line loses the fence's indentation, or the less it has (a blank line has none: it reads as empty).
    return open === undefined ? { text, doc: false } : { text: line.slice(Math.min(fenceIndent, line.search(/\S/))).trimEnd(), doc: true }
  })
}

// No kind: a line that carries no meaning is read as nothing.
type LineKind = 'tag' | 'block' | 'feature' | 'text'

const kindOf = ({ text, doc }: ReadLine): LineKind | undefined => {
  if (doc) return 'text'
  if (text.startsWith('@')) return 'tag'
  if (blockKeyword.test(text)) return 'block'
  if (featureKeyword.test(text)) return 'feature'
  return meaningless(text) ? undefined : 'text'
}

// A Feature: line after a Scenario keyword is a step of its body, never the start of a feature (#259).
const kindsOf = (lines: readonly string[]): { text: string; kind: LineKind | undefined }[] => {
  let open = false
  return docstringsOf(lines).map((line) => {
    const kind = kindOf(line)
    open = open || kind === 'block'
    return { text: line.text, kind: kind === 'feature' && open ? 'text' : kind }
  })
}

// The body and the @wip flag of each scenario that carries an @scenario: tag, keyed by that id: the lines after its
// keyword line up to the next keyword.
const scenariosOf = (lines: readonly string[]): Map<string, ScenarioRecord> => {
  const scenarios: [string, string[], boolean][] = []
  let pending: string | null = null
  let body: string[] | null = null
  let wip = false
  for (const { text, kind } of kindsOf(lines)) {
    // complexity: a flat switch over the line kinds, one case each
    switch (kind) {
      case 'tag': {
        const tag = tagLineOf(text, pending, wip)
        pending = tag.pending
        wip = tag.wip
        break
      }
      case 'block':
        body = null
        if (pending !== null) {
          // Stryker disable next-line ArrayDeclaration: equivalent, the same prefix would lead every body
          body = []
          scenarios.push([pending, body, wip])
        }
        pending = null
        wip = false
        break
      case 'feature':
        pending = null
        wip = false
        break
      case 'text':
        body?.push(text)
        break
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

// The new sides of every file of the diff, one map built once over them: each scenario id holds the bodies the new
// sides hold, and per body whether that copy carries @wip. A scenario that left its file moved (S2's move row) only
// when another file's new side holds the same id and an equal body: ids are unique only within a feature file, so an
// unrelated scenario sharing the id, or a moved copy whose steps changed, is no move — the scenario it left was
// deleted.
type MovedCopies = Map<string, Map<string | symbol, boolean>>

const movedIndexOf = (parsed: readonly ParsedFile[]): MovedCopies => {
  const index: MovedCopies = new Map()
  for (const { after } of parsed) {
    for (const [id, record] of after) {
      let bodies = index.get(id)
      if (bodies === undefined) {
        bodies = new Map()
        index.set(id, bodies)
      }
      // An untagged copy wins over a @wip one, so the answer does not depend on file order.
      bodies.set(record.body, (bodies.get(record.body) ?? true) && record.wip)
    }
  }
  return index
}

// The out_of_spec item a base-side scenario's drift names, or null when it keeps its meaning. The @wip flip is the
// more meaningful drift, so a scenario disabled while a step also changed lists as disabled, not changed (S4 over S18).
// A scenario gone from its file's new side was deleted, unless it moved (S2's move row): then only a destination copy
// that gained @wip lists it disabled (F3), the rest keep their meaning.
const absentItemOf = (path: string, id: string, record: ScenarioRecord, moved: MovedCopies): DriftCandidate | null => {
  const copyWip = moved.get(id)?.get(record.body)
  if (copyWip === undefined) return candidateOf(path, id, 'was deleted')
  return !record.wip && copyWip ? candidateOf(path, id, 'was disabled') : null
}

const itemOf = (
  path: string,
  id: string,
  record: ScenarioRecord,
  current: ScenarioRecord | undefined,
  moved: MovedCopies,
): DriftCandidate | null => {
  if (current === undefined) return absentItemOf(path, id, record, moved)
  if (!record.wip && current.wip) return candidateOf(path, id, 'was disabled')
  return record.body !== current.body ? candidateOf(path, id, 'a step changed') : null
}

const candidatesOf = (parsed: readonly ParsedFile[], moved: MovedCopies): DriftCandidate[] =>
  parsed.flatMap(({ path, before, after }) =>
    [...before].flatMap(([id, record]) => {
      const item = itemOf(path, id, record, after.get(id), moved)
      return item === null ? [] : [item]
    }),
  )

// A scenario present on both sides whose body differs is an issue-level out_of_spec item (design section 1, S18);
// one gone from the new side was deleted (S3); one newly tagged @wip was disabled (S4). The error names no path. One
// pass over a bounded text: the parse and the single move index are linear in the diff's length, and every move test
// is one map lookup.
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
    candidates: candidatesOf(parsed, movedIndexOf(parsed)),
    errors: read.length === files.length ? [] : [{ file: GIT_CHANGES_FILE, location: null, field: null, message }],
  }
}
