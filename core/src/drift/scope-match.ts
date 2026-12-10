// The T5 dialect, matched natively on a validated entry, never by a glob engine (request-scope-contracts.md).

// One star matches any run of items, the empty run included: the classic two-pointer walk, which backtracks only
// to the last star, so a match costs at most pattern length times subject length steps.
const starMatch = <P, S>(
  pattern: readonly P[],
  subject: readonly S[],
  // Read past the end too, where it gets undefined and must say false.
  isStar: (item: P | undefined) => boolean,
  equal: (item: P, other: S) => boolean,
): boolean => {
  let p = 0
  let s = 0
  let star = -1
  let resume = 0
  while (s < subject.length) {
    if (isStar(pattern[p])) {
      star = p
      p += 1
      resume = s
    } else if (p < pattern.length && equal(pattern[p] as P, subject[s] as S)) {
      p += 1
      s += 1
    } else if (star >= 0) {
      p = star + 1
      resume += 1
      s = resume
    } else {
      return false
    }
  }
  while (isStar(pattern[p])) p += 1
  return p === pattern.length
}

// `*` is any run of characters inside one segment; every other character is literal.
const segmentMatches = (entrySegment: string, pathSegment: string): boolean =>
  starMatch(
    [...entrySegment],
    [...pathSegment],
    (character) => character === '*',
    (character, other) => character === other,
  )

// `**` is zero or more whole segments.
export const matchesEntry = (entry: string, path: string): boolean =>
  starMatch(entry.split('/'), path.split('/'), (segment) => segment === '**', segmentMatches)

export const inScope = (entries: readonly string[], path: string): boolean =>
  entries.some((entry) => matchesEntry(entry, path))
