// An entry is a bullet that opens with a backticked path; trailing prose is ignored. Linear, no backtracking.
const entry = /^[-*] `([^`]*)`/

// A hand-written body uses "## Touches"; a GitHub issue form renders its "Touches" field as "### Touches".
const headings = ['## Touches', '### Touches']

// The entries of an issue body's Touches section (docs/technical/decisions/scope-origin.md), up to the
// next heading. The caller validates them (validateScope); an empty span is kept so the validator refuses it.
export function touchesOf(body: string): string[] {
  const lines = body.split(/\r?\n/)
  const start = lines.findIndex((line) => headings.includes(line.trimEnd()))
  if (start === -1) return []
  const paths: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('#')) break
    const match = entry.exec(line)
    if (match !== null) paths.push(match[1] as string)
  }
  return paths
}
