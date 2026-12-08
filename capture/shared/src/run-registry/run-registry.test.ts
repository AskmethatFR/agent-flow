import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { refusalFor } from '../shared/confinement'
import { markEnd, markStart, overlapOf } from './index'
import { overlapsAnother } from './run-registry'
import type { RunMark, Tool } from './run-registry'

const refuse = refusalFor('runs.jsonl')
const overlapping = refuse('overlaps another vitest run')
const malformed = refuse('holds a line that is not a run mark')

describe('overlapsAnother', () => {
  // This run started at 100 and ends at 200.
  const own: RunMark[] = [{ run: 'a', tool: 'vitest', start: 100 }]

  it.each<[string, RunMark[], boolean]>([
    ['no other run', [], false],
    ['another run in flight, started inside the window', [{ run: 'b', tool: 'vitest', start: 150 }], true],
    ['another run in flight, started before the window', [{ run: 'b', tool: 'vitest', start: 50 }], true],
    ['another run in flight, started at this end', [{ run: 'b', tool: 'vitest', start: 200 }], true],
    ['another run started one millisecond after this end', [{ run: 'b', tool: 'vitest', start: 201 }], false],
    ['another run started and ended inside the window', [{ run: 'b', tool: 'vitest', start: 150 }, { run: 'b', end: 180 }], true],
    ['another run that ended at this start', [{ run: 'b', tool: 'vitest', start: 50 }, { run: 'b', end: 100 }], true],
    ['another run that ended one millisecond before this start', [{ run: 'b', tool: 'vitest', start: 50 }, { run: 'b', end: 99 }], false],
    ['another run whose end is listed before its start', [{ run: 'b', end: 99 }, { run: 'b', tool: 'vitest', start: 50 }], false],
    ['another run with an end and no start', [{ run: 'b', end: 150 }], false],
    ['an end of this run only', [{ run: 'a', end: 200 }], false],
  ])('with %s: %s', (_label, others, expected) => {
    expect(overlapsAnother([...own, ...others], 'a', 'vitest', 200)).toBe(expected)
  })

  it('reads the first start of this run', () => {
    expect(overlapsAnother([{ run: 'a', tool: 'vitest', start: 100 }, { run: 'a', tool: 'vitest', start: 300 }, { run: 'b', tool: 'vitest', start: 50 }, { run: 'b', end: 99 }], 'a', 'vitest', 400)).toBe(false)
  })

  // QA-F3 on #131: only a run of the same tool writes the same report path, so only it overlaps.
  it.each<[string, RunMark[], Tool, boolean]>([
    ['a Stryker run in flight, for a vitest run', [{ run: 'b', tool: 'stryker', start: 150 }], 'vitest', false],
    ['a vitest run in flight, for a cucumber-js run', [{ run: 'b', tool: 'vitest', start: 150 }], 'cucumber-js', false],
    ['a cucumber-js run in flight, for a cucumber-js run', [{ run: 'b', tool: 'cucumber-js', start: 150 }], 'cucumber-js', true],
    ['a run that mentions two tools, for a run of the second', [{ run: 'b', tool: 'vitest', start: 150 }, { run: 'b', tool: 'stryker', start: 150 }], 'stryker', true],
  ])('judges %s by its tool', (_label, others, tool, expected) => {
    expect(overlapsAnother([{ run: 'a', tool, start: 100 }, ...others], 'a', tool, 200)).toBe(expected)
  })

  it('reads the first end of another run', () => {
    expect(overlapsAnother([...own, { run: 'b', tool: 'vitest', start: 50 }, { run: 'b', end: 99 }, { run: 'b', end: 150 }], 'a', 'vitest', 200)).toBe(false)
  })

  // The refusal of such a run is overlapOf's (see 'refuses a run with no start of its own').
  it('leaves a run with no start of its own unjudged, whatever the other runs', () => {
    expect(overlapsAnother([{ run: 'b', tool: 'vitest', start: 150 }], 'a', 'vitest', 200)).toBe(false)
  })
})

let root: string
let home: string
let worktree: string
let other: string

const folderOf = (tree: string) =>
  join(home, '.local/state/agent-flow/worktrees', createHash('sha256').update(tree).digest('hex'))
const registryOf = (tree: string) => join(folderOf(tree), 'runs.jsonl')
const at = (ms: number) => new Date(Date.UTC(2026, 10, 29, 12) + ms)

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'run-registry-')))
  home = join(root, 'home')
  worktree = join(root, 'worktree')
  other = join(root, 'other')
  for (const folder of [home, join(worktree, '.agent-flow'), join(other, '.agent-flow')]) mkdirSync(folder, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('the run registry', () => {
  it('marks a start and an end, one line each, in the host state folder of the worktree', () => {
    expect(markStart(home, worktree, 'toolu_01', 'vitest', at(0))).toEqual({ accepted: true })
    expect(markEnd(home, worktree, 'toolu_01', at(5))).toEqual({ accepted: true })
    expect(readFileSync(registryOf(worktree), 'utf8')).toBe(
      '{"run":"toolu_01","tool":"vitest","start":"2026-11-29T12:00:00.000Z"}\n{"run":"toolu_01","end":"2026-11-29T12:00:00.005Z"}\n',
    )
  })

  // QA-F3 on #131: a start names its tool, and only a run of the same tool overlaps.
  it.each<[Tool]>([['cucumber-js'], ['stryker']])('marks the start of a %s run with its tool', (tool) => {
    expect(markStart(home, worktree, 'toolu_01', tool, at(0))).toEqual({ accepted: true })
    expect(readFileSync(registryOf(worktree), 'utf8')).toBe(`{"run":"toolu_01","tool":"${tool}","start":"2026-11-29T12:00:00.000Z"}\n`)
  })

  it('finds no overlap with a run of another tool in flight', () => {
    markStart(home, worktree, 'toolu_02', 'stryker', at(1))
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toBeUndefined()
  })

  it.each<[Tool]>([['cucumber-js'], ['stryker']])('finds the overlap of another %s run in flight, and names the tool', (tool) => {
    markStart(home, worktree, 'toolu_01', tool, at(0))
    markStart(home, worktree, 'toolu_02', tool, at(1))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', tool, at(5))).toEqual(refuse(`overlaps another ${tool} run`))
  })

  it('keys the folder on the realpath of the worktree', () => {
    const link = join(root, 'link')
    symlinkSync(worktree, link)
    expect(markStart(home, link, 'toolu_01', 'vitest', at(0))).toEqual({ accepted: true })
    expect(existsSync(registryOf(worktree))).toBe(true)
  })

  it.each([
    ['no .agent-flow', () => rmSync(join(worktree, '.agent-flow'), { recursive: true })],
    ['a .agent-flow that is a link', () => {
      rmSync(join(worktree, '.agent-flow'), { recursive: true })
      symlinkSync(join(other, '.agent-flow'), join(worktree, '.agent-flow'))
    }],
  ])('marks nothing and creates nothing under the home in a worktree with %s', (_label, prepare) => {
    prepare()
    expect(markStart(home, worktree, 'toolu_01', 'vitest', at(0))).toMatchObject({ accepted: false })
    expect(markEnd(home, worktree, 'toolu_01', at(5))).toMatchObject({ accepted: false })
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toMatchObject({ accepted: false })
    expect(existsSync(join(home, '.local'))).toBe(false)
  })

  it('marks nothing when a folder of the host state is a link', () => {
    const target = join(root, 'target')
    mkdirSync(target)
    symlinkSync(target, join(home, '.local'))
    expect(markStart(home, worktree, 'toolu_01', 'vitest', at(0))).toEqual(refuse('.local must be a real directory'))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(refuse('.local must be a real directory'))
  })

  it('finds no overlap when no other run of the worktree overlaps', () => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toBeUndefined()
  })

  it('refuses a run with no start of its own, whatever the other runs', () => {
    markStart(home, worktree, 'toolu_02', 'vitest', at(1))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(refuse('has no start for this run'))
  })

  it('refuses a run that has already ended, at its second end', () => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    markEnd(home, worktree, 'toolu_01', at(5))
    markEnd(home, worktree, 'toolu_01', at(6))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(6))).toEqual(refuse('has already ended'))
  })

  it('reads the first start of this run', () => {
    markStart(home, worktree, 'toolu_02', 'vitest', at(50))
    markEnd(home, worktree, 'toolu_02', at(200))
    markStart(home, worktree, 'toolu_01', 'vitest', at(100))
    markStart(home, worktree, 'toolu_01', 'vitest', at(300))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(400))).toEqual(overlapping)
  })

  it('finds the overlap of another run of the worktree still in flight', () => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    markStart(home, worktree, 'toolu_02', 'vitest', at(1))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(overlapping)
  })

  it('finds no overlap with another run of the worktree that ended before this run started', () => {
    markStart(home, worktree, 'toolu_02', 'vitest', at(0))
    markEnd(home, worktree, 'toolu_02', at(1))
    markStart(home, worktree, 'toolu_01', 'vitest', at(2))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toBeUndefined()
  })

  it('leaves a run of another worktree out', () => {
    markStart(home, other, 'toolu_02', 'vitest', at(1))
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    markEnd(home, worktree, 'toolu_01', at(5))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toBeUndefined()
  })

  it('refuses a registry that is missing', () => {
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(refuse('is missing'))
  })

  it('refuses a registry that is a link and leaves its target unchanged', () => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    const outside = join(root, 'outside.jsonl')
    writeFileSync(outside, '{"run":"toolu_01","tool":"vitest","start":"2026-11-29T12:00:00.000Z"}\n')
    rmSync(registryOf(worktree))
    symlinkSync(outside, registryOf(worktree))
    expect(markEnd(home, worktree, 'toolu_01', at(5))).toEqual(refuse('must be a regular file, not a link'))
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(refuse('must be a regular file, not a link'))
    expect(readFileSync(outside, 'utf8')).toBe('{"run":"toolu_01","tool":"vitest","start":"2026-11-29T12:00:00.000Z"}\n')
  })

  it('refuses an end that would take the registry past the size ceiling', () => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    writeFileSync(registryOf(worktree), `${'x'.repeat(MAX_TEXT_LENGTH - 10)}\n`)
    expect(markEnd(home, worktree, 'toolu_01', at(5))).toEqual(refuse(`exceeds ${MAX_TEXT_LENGTH} characters`))
  })

  const start = '{"run":"toolu_01","tool":"vitest","start":"2026-11-29T12:00:00.000Z"}'

  it.each([
    ['text that is not JSON', 'garbage'],
    ['null', 'null'],
    ['a run id that is not a string', '{"run":2,"end":"2026-11-29T12:00:00.001Z"}'],
    ['no run id', '{"end":"2026-11-29T12:00:00.001Z"}'],
    ['an end that is not an instant', '{"run":"toolu_02","end":"soon"}'],
    ['an instant not in the form the registry writes', '{"run":"toolu_02","end":"2026-11-29T12:00:00Z"}'],
    ['a start without its tool', '{"run":"toolu_02","start":"2026-11-29T12:00:00.001Z"}'],
    ['a start of a tool the registry does not mark', '{"run":"toolu_02","tool":"jest","start":"2026-11-29T12:00:00.001Z"}'],
    ['a start whose tool is not a string', '{"run":"toolu_02","tool":1,"start":"2026-11-29T12:00:00.001Z"}'],
    ['both a start and an end', '{"run":"toolu_02","tool":"vitest","start":"2026-11-29T12:00:00.001Z","end":"2026-11-29T12:00:00.002Z"}'],
    ['an extra key', '{"run":"toolu_02","end":"2026-11-29T12:00:00.001Z","note":"x"}'],
    ['the keys in another order', '{"end":"2026-11-29T12:00:00.001Z","run":"toolu_02"}'],
    ['neither a start nor an end', '{"run":"toolu_02"}'],
  ])('refuses a registry holding %s', (_label, line) => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    writeFileSync(registryOf(worktree), `${start}\n${line}\n`)
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(malformed)
  })

  it('reads a registry whose last line has no newline, and skips empty lines', () => {
    markStart(home, worktree, 'toolu_01', 'vitest', at(0))
    writeFileSync(registryOf(worktree), `${start}\n\n{"run":"toolu_02","tool":"vitest","start":"2026-11-29T12:00:00.001Z"}`)
    expect(overlapOf(home, worktree, 'toolu_01', 'vitest', at(5))).toEqual(overlapping)
  })
})
