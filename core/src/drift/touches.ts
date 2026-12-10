// A bullet is a dash or star and a space at the start of the line. Its entry is the leading backticked path;
// trailing prose is ignored. Both linear, no backtracking.
const bullet = /^[-*] /
const entry = /^[-*] `([^`]*)`/

// A hand-written body uses "## Touches"; a GitHub issue form renders its "Touches" field as "### Touches".
const headings = ['## Touches', '### Touches']

export type Touches = { readonly paths: string[] } | { readonly refused: string }

// The entries of an issue body's Touches section (docs/technical/decisions/scope-origin.md), up to the
// next heading. The caller validates them (validateScope); an empty span is kept so the validator refuses it.
// No section, or a bullet that is not a backticked path, refuses the whole section (design Q7). The refusal
// never quotes the body.
export function touchesOf(body: string): Touches {
  const lines = body.split(/\r?\n/)
  const start = lines.findIndex((line) => headings.includes(line.trimEnd()))
  if (start === -1) return { refused: 'has no Touches section' }
  const paths: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('#')) break
    if (!bullet.test(line)) continue
    const match = entry.exec(line)
    if (match === null) return { refused: 'has a Touches entry that is not a backticked path' }
    paths.push(match[1] as string)
  }
  return { paths }
}
