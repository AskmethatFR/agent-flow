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
  // git's "\ No newline at end of file" marker is a line of neither side. The header lines land before the first
  // scenario, and a hunk header reads as a tag line with no @scenario: tag on both sides: neither changes a scenario.
  const text = lines.filter((line) => !line.startsWith('\\'))
  return [
    {
      path: named.startsWith('b/') ? named.slice('b/'.length) : named,
      old: text.filter((line) => !line.startsWith('+')).map((line) => line.slice(1)),
      now: text.filter((line) => !line.startsWith('-')).map((line) => line.slice(1)),
    },
  ]
}

const filesOf = (diff: string): (FileSides | null)[] => diff.split(/^diff --git /m).flatMap(fileOf)

// The id the @scenario: tag of a tag line names, if it holds one.
const scenarioIdOf = (tags: string): string | undefined =>
  tags.split(/\s/).find((tag) => tag.startsWith(scenarioTag))?.slice(scenarioTag.length)

// A line that carries no meaning in a scenario body: a blank line, or a '#' comment line. Appending a scenario after
// the last one adds a blank line to its body; a comment above a scenario would change the body of the one before it.
const meaningless = (text: string): boolean => text === '' || text.startsWith('#')

// The body of each scenario that carries an @scenario: tag, keyed by that id: the lines after its keyword line up to
// the next keyword.
const scenariosOf = (lines: readonly string[]): Map<string, string | symbol> => {
  const scenarios: [string, string[]][] = []
  let pending: string | null = null
  let body: string[] | null = null
  for (const line of lines) {
    const text = line.trim()
    if (text.startsWith('@')) {
      pending = scenarioIdOf(text) ?? pending
    } else if (blockKeyword.test(text)) {
      body = null
      if (pending !== null) scenarios.push([pending, (body = [])])
      pending = null
    } else if (!meaningless(text)) {
      // A step's indentation carries no meaning either, so a body holds its lines trimmed (S19).
      body?.push(text)
    }
  }
  return keyedOf(scenarios)
}

// A repeated id keys a fresh symbol, which equals no body: it is listed, never last-wins.
const keyedOf = (scenarios: readonly [string, readonly string[]][]): Map<string, string | symbol> => {
  const bodies = new Map<string, string | symbol>()
  for (const [id, lines] of scenarios) bodies.set(id, bodies.has(id) ? Symbol(id) : lines.join('\n'))
  return bodies
}

const candidateOf = (path: string, id: string): DriftCandidate => ({
  kind: 'out_of_spec',
  // A path holds no NUL, so the subject names one scenario of one file.
  subject: `${path}\0${id}`,
  location: null,
  step: null,
  text: `${path}, scenario ${id}: a step changed`,
})

// A scenario present on both sides whose body differs is an issue-level out_of_spec item (design section 1, S18).
// The error names no path. One pass over a bounded text: the parse is linear in the diff's length.
export const scenarioDriftOf = (diff = ''): ScenarioDrift => {
  if (diff.length > MAX_FEATURE_DIFF_LENGTH) {
    const message = `the .feature diff is longer than ${MAX_FEATURE_DIFF_LENGTH} characters, so no changed scenario is read`
    return { candidates: [], errors: [{ file: GIT_CHANGES_FILE, location: null, field: null, message }] }
  }
  const files = filesOf(diff)
  const read = files.filter((file) => file !== null)
  const message = 'a .feature file of the diff shows no text, so its scenarios are not read'
  return {
    candidates: read.flatMap(({ path, old, now }) => {
      const before = scenariosOf(old)
      return [...scenariosOf(now)]
        .filter(([id, body]) => before.has(id) && before.get(id) !== body)
        .map(([id]) => candidateOf(path, id))
    }),
    errors: read.length === files.length ? [] : [{ file: GIT_CHANGES_FILE, location: null, field: null, message }],
  }
}
