import { describe, expect, it } from 'vitest'
import { MAX_FEATURE_DIFF_LENGTH, scenarioDriftOf } from './scenario-diff'

// A git diff of one .feature file with the whole file as context, as the daemon asks for it.
const fileDiff = (path: string, lines: readonly string[]): string => {
  const oldCount = lines.filter((line) => !line.startsWith('+') && !line.startsWith('\\')).length
  const newCount = lines.filter((line) => !line.startsWith('-') && !line.startsWith('\\')).length
  return [
    `diff --git a/${path} b/${path}`,
    'index da237ef..546d59c 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${oldCount} +1,${newCount} @@`,
    ...lines,
    '',
  ].join('\n')
}

const changedS4 = [
  ' @feature:sample',
  ' Feature: A sample',
  ' ',
  '   @scenario:S4',
  '   Scenario: S4 of the sample',
  '     Given a list',
  '-    Then the list is empty',
  '+    Then the list shows 1 item',
]

const item = (path: string, id: string) => ({
  kind: 'out_of_spec',
  subject: `${path}\0${id}`,
  location: null,
  step: null,
  text: `${path}, scenario ${id}: a step changed`,
})

const itemFor = (path: string, id: string, reason: string) => ({
  kind: 'out_of_spec',
  subject: `${path}\0${id}`,
  location: null,
  step: null,
  text: `${path}, scenario ${id}: ${reason}`,
})

describe('scenarioDriftOf', () => {
  it('lists a scenario whose step changed as one issue-level out_of_spec candidate', () => {
    expect(scenarioDriftOf(fileDiff('features/phase-9/sample.feature', changedS4))).toEqual({
      candidates: [item('features/phase-9/sample.feature', 'S4')],
      errors: [],
    })
  })

  // S3 of features/phase-5/scenario-drift.feature: the base held S4 and S5; S5 is gone from the new side.
  it('lists a scenario deleted from the file as one out_of_spec candidate saying it was deleted', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
      '-',
      '-  @scenario:S5',
      '-  Scenario: S5 of the sample',
      '-    Given another list',
      '-    Then the list is gone',
    ]
    expect(scenarioDriftOf(fileDiff('features/phase-9/sample.feature', lines))).toEqual({
      candidates: [itemFor('features/phase-9/sample.feature', 'S5', 'was deleted')],
      errors: [],
    })
  })

  // F1: git names a deleted file's new side /dev/null; its scenarios belong to the real path of the removed side, so
  // two deleted files never collapse onto one subject.
  it("lists a deleted file's scenarios under their real path, not /dev/null", () => {
    const diff = [
      'diff --git a/features/phase-9/sample.feature b/features/phase-9/sample.feature',
      'deleted file mode 100644',
      'index da237ef..0000000',
      '--- a/features/phase-9/sample.feature',
      '+++ /dev/null',
      '@@ -1,6 +0,0 @@',
      '-@feature:sample',
      '-Feature: A sample',
      '-',
      '-  @scenario:S4',
      '-  Scenario: S4',
      '-    Then the list is empty',
      '',
    ].join('\n')
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [itemFor('features/phase-9/sample.feature', 'S4', 'was deleted')],
      errors: [],
    })
  })

  // F2: git's headers carry one side prefix each — b/ on the new side, a/ on the removed one — so a deleted file
  // whose real path begins with b/ keeps that b/: it is stripped once, never twice.
  it('strips one prefix per side for a deleted file whose real path begins with b/', () => {
    const diff = [
      'diff --git a/b/x.feature b/b/x.feature',
      'deleted file mode 100644',
      'index da237ef..0000000',
      '--- a/b/x.feature',
      '+++ /dev/null',
      '@@ -1,5 +0,0 @@',
      '-@feature:sample',
      '-',
      '-  @scenario:S4',
      '-  Scenario: S4',
      '-    Then the list is empty',
      '',
    ].join('\n')
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [itemFor('b/x.feature', 'S4', 'was deleted')],
      errors: [],
    })
  })

  // qa F1 / dev-lead F4: a deleted-file chunk git shows with no --- line is unreadable, never /dev/null: one error and
  // no candidate.
  it('gives one error naming no path for a deleted-file chunk git shows with no --- line', () => {
    const diff = [
      'diff --git a/features/phase-9/sample.feature b/features/phase-9/sample.feature',
      'deleted file mode 100644',
      'index da237ef..0000000',
      '+++ /dev/null',
      '@@ -1,6 +0,0 @@',
      '-@feature:sample',
      '-Feature: A sample',
      '-',
      '-  @scenario:S4',
      '-  Scenario: S4',
      '-    Then the list is empty',
      '',
    ].join('\n')
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [],
      errors: [{ file: 'git-changes', location: null, field: null, message: 'a .feature file of the diff shows no text, so its scenarios are not read' }],
    })
  })

  // git ends the --- line with a tab when the removed path holds a space, as it ends the +++ header.
  it('names a deleted file whose removed path holds a space without the tab git ends its header with', () => {
    const diff = [
      'diff --git a/x y.feature b/x y.feature',
      'deleted file mode 100644',
      'index da237ef..0000000',
      '--- a/x y.feature\t',
      '+++ /dev/null',
      '@@ -1,5 +0,0 @@',
      '-@feature:sample',
      '-',
      '-  @scenario:S4',
      '-  Scenario: S4',
      '-    Then the list is empty',
      '',
    ].join('\n')
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [itemFor('x y.feature', 'S4', 'was deleted')],
      errors: [],
    })
  })

  // S4 of features/phase-5/scenario-drift.feature: the base held S4 with no @wip; the new side tags it @wip.
  it('lists a scenario newly tagged @wip as one out_of_spec candidate saying it was disabled', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '+  @wip',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was disabled')],
      errors: [],
    })
  })

  it('reads the @wip tag among the other tags of its line', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '+  @smoke  @wip\t@slow',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was disabled')],
      errors: [],
    })
  })

  // The @wip flag starts false and only a tag line makes it true: a scenario no tag line ever mentions is never @wip,
  // whatever the diff's shape (kills the initial-true mutant).
  it('lists a scenario newly tagged @wip when its file shows no Feature: line', () => {
    const lines = [
      '+  @wip',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was disabled')],
      errors: [],
    })
  })

  // The @wip flip is the more meaningful drift: a scenario disabled while a step also changed is listed as disabled.
  it('lists a scenario disabled and changed in step as disabled, the @wip flip first', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '+  @wip',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '-    Then the list is empty',
      '+    Then the list shows 1 item',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was disabled')],
      errors: [],
    })
  })

  // Losing @wip is not an item (S2's last row): the tag leaves the new side, the body stays.
  it('lists nothing when a scenario loses its @wip tag', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '-  @wip',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // A tag line above Feature: belongs to the feature, never to the first scenario: it must not leak as a false
  // "was disabled" (qa F4).
  it('lists nothing for a @wip tag line above Feature: that belongs to the feature', () => {
    const lines = [
      '+@wip',
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // A new-side duplicate whose second copy carries @wip keeps the flag on the record: the base copy was not tagged, so
  // the duplicate still lists as disabled (qa F1's :113:102 mutants).
  it('lists a scenario whose new side repeats its id with the second copy tagged @wip as disabled', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
      '+',
      '+  @wip',
      '+  @scenario:S4',
      '+  Scenario: S4 again',
      '+    Given a list',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was disabled')],
      errors: [],
    })
  })

  // A scenario moved to another file and newly tagged @wip there is the same drift as one tagged in place (F3): the
  // move counts only while the destination copy did not gain @wip.
  it('lists a scenario moved to another file and newly tagged @wip there as disabled', () => {
    const diff =
      fileDiff('a.feature', [
        ' @feature:sample',
        ' Feature: A sample',
        ' ',
        '-  @scenario:S4',
        '-  Scenario: S4 of the sample',
        '-    Given a list',
        '-    Then the list is empty',
      ]) +
      fileDiff('b.feature', [
        '+@feature:other',
        '+Feature: Another',
        '+',
        '+  @wip',
        '+  @scenario:S4',
        '+  Scenario: S4 of the sample',
        '+    Given a list',
        '+    Then the list is empty',
      ])
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was disabled')],
      errors: [],
    })
  })

  // The base ended without a newline and the agent appended S6: the marker belongs to neither side.
  it("reads git's no-newline marker inside a hunk as no line of either side", () => {
    const lines = [
      ...changedS4.slice(0, 6),
      '-    Then the list is empty',
      '\\ No newline at end of file',
      '+    Then the list is empty',
      '+',
      '+  @scenario:S6',
      '+  Scenario: S6 of the sample',
      '+    Then the list is sorted',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // git ends a file header with a tab when the path holds a space.
  it('names a path that holds a space without the tab git ends its header with', () => {
    const diff = fileDiff('f d/a b.feature', changedS4).replace('+++ b/f d/a b.feature\n', '+++ b/f d/a b.feature\t\n')
    expect(scenarioDriftOf(diff).candidates).toEqual([item('f d/a b.feature', 'S4')])
  })

  // shortcut: a path git quotes (a quote, a backslash or a control byte in it) is named as git quoted it; unquote it
  // if such feature paths turn up in practice.
  it('names a path git quoted as git quoted it', () => {
    const diff = fileDiff('a.feature', changedS4).replace('+++ b/a.feature\n', '+++ "b/q\\"t.feature"\t\n')
    expect(scenarioDriftOf(diff).candidates).toEqual([item('"b/q\\"t.feature"', 'S4')])
  })

  it.each(['Background:', 'Rule:'])('ends a scenario at the next %s line, which belongs to no scenario', (keyword) => {
    const lines = [...changedS4.slice(0, 6), '     Then the list is empty', `-  ${keyword} before`, `+  ${keyword} after`, '-    Given one', '+    Given two']
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([])
  })

  it.each([
    ['a new scenario', [...changedS4.slice(0, 6), '     Then the list is empty', '+', '+  @scenario:S6', '+  Scenario: S6', '+    Then it is new']],
    ['a new file', changedS4.filter((line) => !line.startsWith('-')).map((line) => `+${line.slice(1)}`)],
    ['a change in a scenario with no @scenario tag', changedS4.map((line) => line.replace('@scenario:S4', '@smoke'))],
  ])('lists nothing for %s', (_, lines) => {
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  it.each(['Scenario Outline:', 'Scenario Template:', 'Example:'])('reads a scenario opened by %s', (keyword) => {
    const lines = changedS4.map((line) => line.replace('Scenario:', keyword))
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  it('finds the @scenario: tag among the other tags of its lines', () => {
    const lines = changedS4.map((line) => line.replace('@scenario:S4', '@smoke  @scenario:S4\t@slow'))
    lines.splice(4, 0, '   @wip')
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  it('lists the changed scenario of each file under its own path', () => {
    const diff = fileDiff('a.feature', changedS4) + fileDiff('b.feature', changedS4.map((line) => line.replace('S4', 'S7')))
    expect(scenarioDriftOf(diff).candidates).toEqual([item('a.feature', 'S4'), item('b.feature', 'S7')])
  })

  // Security: a hunk line is read by the counts of its header, so a file's text cannot pose as a header of the diff.
  it('reads a step that looks like a file or hunk header as a line of the file', () => {
    const lines = [...changedS4, '+++ b/other.feature', '+@@ -1,1 +1,9 @@']
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  it.each([
    ['a step that names a keyword after its start', '    Then it shows Example: one', '    Then it shows Example: two'],
    ['a step that holds a file header after its start', '    Then diff --git a/x b/x', '    Then diff --git a/y b/y'],
    ['a step that names Feature: after its start', '    Then it shows Feature: one', '    Then it shows Feature: two'],
  ])('lists %s changed, read as a step', (_, before, after) => {
    const lines = [...changedS4.slice(0, 6), `-${before}`, `+${after}`]
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  it('opens a file only at a line that starts with its header, never at a step that holds one', () => {
    const lines = [...changedS4.slice(0, 5), '     Given diff --git a/x b/x', '-    Then the list is empty', '+    Then the list shows 1 item']
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  it('lists nothing for a blank line added between two steps', () => {
    const lines = [...changedS4.slice(0, 6), '+', '     Then the list is empty']
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // S2's re-indent row: a step's indentation carries no meaning, so a scenario that only re-indents is not drift.
  it('lists nothing when a step keeps its text and is re-indented', () => {
    const lines = [...changedS4.slice(0, 6), '-    Then the list is empty', '+      Then the list is empty']
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  it('lists nothing when a step keeps its text and gains trailing spaces', () => {
    const lines = [...changedS4.slice(0, 6), '-    Then the list is empty', '+    Then the list is empty   ']
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // S2's comment row. A '#' line carries no meaning, so it belongs to no scenario: without the skip, a comment added
  // above a scenario extends the body of the scenario before it, which is drift though its text never changed.
  it('lists nothing for a comment line added above a scenario that follows another', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S3',
      '   Scenario: S3 of the sample',
      '     Given a list',
      '     Then the list is empty',
      ' ',
      '+  # a note kept above S4',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  it('lists nothing for a comment line added between two steps of a scenario', () => {
    const lines = [...changedS4.slice(0, 6), '+    # a note between two steps', '     Then the list is empty']
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // The skip must not blind the detector: a step that only starts with '#' is no comment, so it stays a step.
  it('reads a step whose text starts with # as a step', () => {
    const lines = [...changedS4.slice(0, 6), '-    Then the list is empty', '+    Then the list is #1 sorted']
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  // The trim must not blind the detector: a real text change stays listed whatever the indentation.
  it('lists a step whose text changed as well as its indentation', () => {
    const lines = [...changedS4.slice(0, 6), '-    Then the list is empty', '+      Then the list shows 1 item']
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  // S2's move row. Today nothing is listed for a scenario that left a file, so this pins the shape S20's
  // deleted-scenario item must consult before flagging a scenario that only moved: S20 stays green on it.
  it('lists nothing when a scenario left one file of the diff and sits unchanged under another path', () => {
    const diff =
      fileDiff('features/phase-9/sample.feature', [
        ' @feature:sample',
        ' Feature: A sample',
        ' ',
        '-  @wip',
        '-  @scenario:S4',
        '-  Scenario: S4 of the sample',
        '-    Given a list',
        '-    Then the list is empty',
      ]) +
      fileDiff('features/phase-9/sample-moved.feature', [
        '+@feature:sample-moved',
        '+Feature: A sample moved',
        '+',
        '+  @wip',
        '+  @scenario:S4',
        '+  Scenario: S4 of the sample',
        '+    Given a list',
        '+    Then the list is empty',
      ])
    expect(scenarioDriftOf(diff)).toEqual({ candidates: [], errors: [] })
  })

  // QA F1: a scenario id is unique only within a feature file, so another file holding the same id is a move only when
  // its new side's body is equal; an unrelated scenario with a different body does not hide the deletion.
  it('lists a scenario as deleted when another file of the diff holds the same id but a different body', () => {
    const diff =
      fileDiff('a.feature', [
        ' @feature:sample',
        ' Feature: A sample',
        ' ',
        '-  @scenario:S1',
        '-  Scenario: S1 of the sample',
        '-    Given a list',
        '-    Then the list is empty',
      ]) +
      fileDiff('b.feature', [
        '+@feature:other',
        '+Feature: Another',
        '+',
        '+  @scenario:S1',
        '+  Scenario: S1 of another',
        '+    Given a different list',
        '+    Then it shows something else',
      ])
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [itemFor('a.feature', 'S1', 'was deleted')],
      errors: [],
    })
  })

  // A scenario that moved but whose steps also changed is a deletion of the old one, not a move: the other file's copy
  // has a different body.
  it('lists a scenario moved with changed steps as deleted', () => {
    const diff =
      fileDiff('a.feature', [
        ' @feature:sample',
        ' Feature: A sample',
        ' ',
        '-  @scenario:S4',
        '-  Scenario: S4 of the sample',
        '-    Given a list',
        '-    Then the list is empty',
      ]) +
      fileDiff('b.feature', [
        '+@feature:other',
        '+Feature: Another',
        '+',
        '+  @scenario:S4',
        '+  Scenario: S4 of the sample',
        '+    Given a list',
        '+    Then the list shows 1 item',
      ])
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [itemFor('a.feature', 'S4', 'was deleted')],
      errors: [],
    })
  })

  // A body keeps its own lines apart: a step split in two is a change even when the two halves spell the old text.
  it('lists a step whose single written line is split in two as changed', () => {
    const split = [...changedS4.slice(0, 5), '-    Given alist', '+    Given a', '+    list', '     Then the list is empty']
    expect(scenarioDriftOf(fileDiff('a.feature', split)).candidates).toEqual([item('a.feature', 'S4')])
  })

  // The move index keeps every copy of a repeated id across the diff's files: a scenario that moved onto one copy is
  // not read as deleted by a later file holding the same id with a different body.
  it('lists nothing when a scenario moved onto one of two files that hold its id', () => {
    const diff =
      fileDiff('a.feature', [
        ' @feature:sample',
        ' Feature: A sample',
        ' ',
        '-  @scenario:S4',
        '-  Scenario: S4 of the sample',
        '-    Given a list',
        '-    Then the list is empty',
      ]) +
      fileDiff('b.feature', [
        '+@feature:other',
        '+Feature: Another',
        '+',
        '+  @scenario:S4',
        '+  Scenario: S4 of the sample',
        '+    Given a list',
        '+    Then the list is empty',
      ]) +
      fileDiff('c.feature', [
        '+@feature:third',
        '+Feature: A third',
        '+',
        '+  @scenario:S4',
        '+  Scenario: S4 of the third',
        '+    Given a different list',
      ])
    expect(scenarioDriftOf(diff)).toEqual({ candidates: [], errors: [] })
  })

  // S2's re-indent row on a file of two scenarios: the trims of the second scenario's body must not be seeded
  // from the first, so a re-indented S7 after an unchanged S4 stays no drift.
  it('lists nothing when the second scenario of a file is re-indented', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
      ' ',
      '   @scenario:S7',
      '   Scenario: S7 of the sample',
      '     Given a list',
      '-    Then the list is sorted',
      '+      Then the list is sorted   ',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // A scenario with no step yet keeps an empty body: a step added to it is a change, and the empty body of the
  // scenario before it must not stand in for it.
  it('lists a step added to a scenario that had none', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
      ' ',
      '   @scenario:S7',
      '   Scenario: S7 of the sample',
      '+    Given a list',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S7')])
  })

  it('lists a step split over two lines as changed', () => {
    const lines = [...changedS4.slice(0, 5), '-    Given a', '-    list', '+    Given a    list', '     Then the list is empty']
    expect(scenarioDriftOf(fileDiff('a.feature', lines)).candidates).toEqual([item('a.feature', 'S4')])
  })

  it('reads no line of a file whose diff holds no hunk', () => {
    const diff = `diff --git a/a.feature b/a.feature\nold mode 100644\nnew mode 100755\n${fileDiff('b.feature', changedS4)}`
    expect(scenarioDriftOf(diff).candidates).toEqual([item('b.feature', 'S4')])
  })

  // Security F1: a .feature chunk with no hunk (binary, mode only, empty new file) is never read as no change.
  it('gives one error naming no path for a .feature chunk git shows with no hunk, and still reads the others', () => {
    const diff = `diff --git a/a.feature b/a.feature\nindex da237ef..546d59c 100644\nBinary files a/a.feature and b/a.feature differ\n${fileDiff('b.feature', changedS4)}`
    expect(scenarioDriftOf(diff)).toEqual({
      candidates: [item('b.feature', 'S4')],
      errors: [{ file: 'git-changes', location: null, field: null, message: 'a .feature file of the diff shows no text, so its scenarios are not read' }],
    })
  })

  // Security F2: a repeated @scenario id never lets a later body hide an earlier one.
  it.each([
    ['the new side', [...changedS4, '+', '+  @scenario:S4', '+  Scenario: S4 again', '+    Given a list', '+    Then the list is empty']],
    ['the base side', [...changedS4.slice(0, 6), '     Then the list is empty', '-', '-  @scenario:S4', '-  Scenario: S4 again', '-    Given a list', '-    Then the list shows 1 item']],
    ['the base side, its last copy holding the new body', [...changedS4, '-', '-  @scenario:S4', '-  Scenario: S4 again', '-    Given a list', '-    Then the list shows 1 item']],
  ])('lists a scenario whose id repeats on %s', (_, lines) => {
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  // A repeated id on both sides keys a fresh symbol on each: no body equals another, so it stays listed (qa F1's
  // :113:77 mutant, whose empty record would compare undefined against undefined).
  it('lists a scenario whose id repeats on both sides of the diff', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   Scenario: S4 of the sample',
      '     Given a list',
      '     Then the list is empty',
      '-',
      '-  @scenario:S4',
      '-  Scenario: S4 again',
      '-    Given a list',
      '+',
      '+  @scenario:S4',
      '+  Scenario: S4 again',
      '+    Given a list',
      '+    Then the list shows 1 item',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  // S6..S9 of features/phase-5/scenario-drift.feature (#259): a docstring's contents are compared as written, and
  // never read as tags or keywords.
  const sample = (...body: string[]): string[] => [
    ' @feature:sample',
    ' Feature: A sample',
    ' ',
    '   @scenario:S4',
    '   Scenario: S4 of the sample',
    '     Given a list',
    ...body,
  ]
  const fence = '     """'

  it('lists a scenario whose docstring lost the relative indentation of a line as changed', () => {
    const lines = sample(' ' + fence, '-      key:', '-        child: 1', '+      key:', '+      child: 1', ' ' + fence)
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  it('lists nothing for a docstring that is only re-indented as a whole', () => {
    const lines = sample('-    """', '-    key:', '-      child: 1', '-    """', '+      """', '+      key:', '+        child: 1', '+      """')
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  // The scenario after a docstring is read again once the docstring closes: its own step change is listed, and its
  // @wip stays unset, whatever the docstring held.
  const followedByS5 = [' ', '   @scenario:S5', '   Scenario: S5 of the sample', '-    Given a list', '+    Given a list now']

  // A fence line is no content: moving the closing fence alone changes nothing the docstring holds.
  it('lists nothing when only the closing fence of a docstring is re-indented', () => {
    const lines = sample(' ' + fence, '     key:', '-     """', '+         """')
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [], errors: [] })
  })

  it.each(['@wip', '@scenario:S5'])('reads a docstring line %s as no tag of the scenario that follows', (tag) => {
    const lines = [...sample(' ' + fence, '+     ' + tag, ' ' + fence), ...followedByS5]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [item('a.feature', 'S4'), item('a.feature', 'S5')],
      errors: [],
    })
  })

  // A fence at column 0 is a fence all the same: its content is not read as tags, and the lines after it are read again.
  it('reads a docstring fenced at column 0 as body text, and the scenario after it again', () => {
    const lines = [...sample(' """', '-a line', '+@wip', ' """'), ...followedByS5]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [item('a.feature', 'S4'), item('a.feature', 'S5')],
      errors: [],
    })
  })

  // A fence may name a content type after its quotes.
  it('reads a docstring opened with a content type as body text', () => {
    const lines = sample(' ' + fence + 'json', '-     a line', '+     @wip', ' ' + fence, ...followedByS5)
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({
      candidates: [item('a.feature', 'S4'), item('a.feature', 'S5')],
      errors: [],
    })
  })

  const bothListed = { candidates: [item('a.feature', 'S4'), item('a.feature', 'S5')], errors: [] }
  const ticks = '     ```'

  it('reads a line inside a ``` block as body text, never as a tag', () => {
    const lines = sample(' ' + ticks, '-     a line', '+     @wip', ' ' + ticks, ...followedByS5)
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual(bothListed)
  })

  it('reads a """ line inside a ``` block as neither an opening nor a closing fence', () => {
    const lines = sample(' ' + ticks, '-     a line', '+     """', '+     @wip', ' ' + ticks, ...followedByS5)
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual(bothListed)
  })

  it('reads a ``` line inside a """ block as neither an opening nor a closing fence', () => {
    const lines = sample(' ' + fence, '-     a line', '+     ```', '+     @wip', ' ' + fence, ...followedByS5)
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual(bothListed)
  })

  // A docstring the file never closes runs to its end: what follows is body text, never a tag or a keyword.
  it('reads every line after an unterminated docstring as its body text', () => {
    const lines = sample(' ' + fence, '-     a line', '+     @wip', '+   Scenario: S5 of the sample')
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  // A content line indented less than its fence loses only the indentation it has.
  it('reads a docstring line indented less than its fence as body text', () => {
    const lines = sample(' ' + fence, '-  a line', '+  @wip', ' ' + fence, ...followedByS5)
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual(bothListed)
  })

  it('reads a keyword line inside a docstring as no end of the scenario', () => {
    const lines = sample(' ' + fence, '-     a step line', '+     Scenario: not a scenario', ' ' + fence, '     Then the list is empty')
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  // A line outside any scenario that merely mentions Feature: is no Feature line: the tag above it stays pending.
  it('keeps the tag above a line that only mentions Feature: for the scenario below', () => {
    const lines = [
      ' @feature:sample',
      ' Feature: A sample',
      ' ',
      '   @scenario:S4',
      '   A note on the Feature: above',
      '   Scenario: S4 of the sample',
      '-    Given a list',
      '+    Given a list now',
    ]
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  it('reads a step line beginning Feature: as a step', () => {
    const lines = sample('-    Feature: toggle is on', '+    Feature: toggle is off')
    expect(scenarioDriftOf(fileDiff('a.feature', lines))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  // S10: a scenario that moved onto two copies, the @wip one listed last, still moves onto the untagged copy.
  it('lists nothing when a scenario moved onto an untagged copy and a later copy tagged @wip', () => {
    const copy = (path: string, tag: string[]) =>
      fileDiff(path, [
        '+@feature:other',
        '+Feature: Another',
        '+',
        ...tag,
        '+  @scenario:S4',
        '+  Scenario: S4 of the sample',
        '+    Given a list',
      ])
    const diff =
      fileDiff('a.feature', [
        ' @feature:sample',
        ' Feature: A sample',
        ' ',
        '-  @scenario:S4',
        '-  Scenario: S4 of the sample',
        '-    Given a list',
      ]) +
      copy('b.feature', []) +
      copy('c.feature', ['+  @wip'])
    expect(scenarioDriftOf(diff)).toEqual({ candidates: [], errors: [] })
  })

  // The daemon's buffer already bounds the output; core refuses a longer one rather than read part of it.
  const padded = (length: number): string => {
    const diff = fileDiff('a.feature', changedS4)
    return diff + 'x'.repeat(length - diff.length)
  }

  it('reads a diff of exactly the length cap', () => {
    expect(scenarioDriftOf(padded(MAX_FEATURE_DIFF_LENGTH))).toEqual({ candidates: [item('a.feature', 'S4')], errors: [] })
  })

  it('lists nothing and gives one error naming no path for a diff one past the length cap', () => {
    expect(scenarioDriftOf(padded(MAX_FEATURE_DIFF_LENGTH + 1))).toEqual({
      candidates: [],
      errors: [{ file: 'git-changes', location: null, field: null, message: 'the .feature diff is longer than 1048576 characters, so no changed scenario is read' }],
    })
  })
})
