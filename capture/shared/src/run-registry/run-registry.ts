import { join } from 'node:path'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, readContractFile, refusalFor } from '../shared/confinement'
import type { Rejected } from '../shared/confinement'
import { hostStateFolder } from '../shared/host-state'

// A start or an end of one vitest run, by its tool_use_id, the instant in epoch milliseconds.
export type RunMark = { readonly run: string; readonly start: number } | { readonly run: string; readonly end: number }

const registryFile = 'runs.jsonl'
const refuse = refusalFor(registryFile)

const startLine = (run: string, at: Date): string => JSON.stringify({ run, tool: 'vitest', start: at.toISOString() })
const endLine = (run: string, at: Date): string => JSON.stringify({ run, end: at.toISOString() })

const timeOf = (marks: readonly RunMark[], run: string, key: 'start' | 'end'): number | undefined => {
  const mark = marks.find((candidate) => candidate.run === run && key in candidate)
  return mark === undefined ? undefined : Reflect.get(mark, key)
}

// Overlap (docs/technical/decisions/verified-facts.md S17): another run of the worktree overlaps this
// one when it started no later than this end and has no end, or ended no earlier than this start. A
// start with no end blocks, whatever the reason the end never came (ruling 2026-11-29). A run with
// no start of its own overlaps nothing here: overlapOf refuses it before this is asked.
export const overlapsAnother = (marks: readonly RunMark[], run: string, end: number): boolean => {
  const start = timeOf(marks, run, 'start')
  if (start === undefined) return false
  return marks.some((mark) => {
    if (mark.run === run || !('start' in mark) || mark.start > end) return false
    const otherEnd = timeOf(marks, mark.run, 'end')
    return otherEnd === undefined || otherEnd >= start
  })
}

// A line is read back only when it is, byte for byte, a line this registry writes.
const markOf = (line: string): RunMark | undefined => {
  try {
    const { run, start, end } = JSON.parse(line)
    const at = new Date(start ?? end)
    if (typeof run !== 'string') return undefined
    if (line === startLine(run, at)) return { run, start: at.getTime() }
    if (line === endLine(run, at)) return { run, end: at.getTime() }
  } catch {}
  return undefined
}

const marksOf = (text: string): RunMark[] | undefined => {
  const marks = text
    .split('\n')
    .filter((line) => line !== '')
    .map(markOf)
  return marks.every((mark) => mark !== undefined) ? marks : undefined
}

type Registry = {
  readonly markStart: (home: string, worktree: string, run: string, at: Date) => ValidationResult
  readonly markEnd: (home: string, worktree: string, run: string, at: Date) => ValidationResult
  readonly overlapOf: (home: string, worktree: string, run: string, end: Date) => Rejected | undefined
}

// The registry exists only for a worktree whose .agent-flow is a real directory; its folder is the
// host state folder of the worktree realpath, and runs.jsonl is written only through appendLine.
const registryOf = (home: string, worktree: string): string | Rejected => {
  const confined = confineAgentFlow(worktree, refuse)
  if ('accepted' in confined) return confined
  return hostStateFolder(home, confined.realWorktree, refuse)
}

export function createRunRegistry(io: AppendIo): Registry {
  const append = (home: string, worktree: string, line: string): ValidationResult => {
    const folder = registryOf(home, worktree)
    if (typeof folder !== 'string') return folder
    return appendLine(io, folder, join(folder, registryFile), line, refuse)
  }
  return {
    markStart: (home, worktree, run, at) => append(home, worktree, startLine(run, at)),
    markEnd: (home, worktree, run, at) => append(home, worktree, endLine(run, at)),
    overlapOf: (home, worktree, run, end) => {
      const folder = registryOf(home, worktree)
      if (typeof folder !== 'string') return folder
      const file = readContractFile(io, join(folder, registryFile), refuse)
      if ('accepted' in file) return file
      const marks = marksOf(file.text)
      if (marks === undefined) return refuse('holds a line that is not a run mark')
      if (timeOf(marks, run, 'start') === undefined) return refuse('has no start for this run')
      if (marks.filter((mark) => mark.run === run && 'end' in mark).length > 1) return refuse('has already ended')
      return overlapsAnother(marks, run, end.getTime()) ? refuse('overlaps another vitest run') : undefined
    },
  }
}
