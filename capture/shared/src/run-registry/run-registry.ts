import { join } from 'node:path'
import type { ValidationResult } from '@agent-flow/core/contracts'
import { appendLine } from '../shared/confined-append'
import type { AppendIo } from '../shared/confined-append'
import { confineAgentFlow, readContractFile, refusalFor } from '../shared/confinement'
import type { Rejected } from '../shared/confinement'
import { hostStateFolder } from '../shared/host-state'

export type Tool = 'vitest' | 'cucumber-js' | 'stryker'

const tools: readonly unknown[] = ['vitest', 'cucumber-js', 'stryker']

// A start of one run of a tool or an end of one run, by its tool_use_id, the instant in epoch
// milliseconds. A command that mentions several tools has one start per tool.
export type RunMark =
  | { readonly run: string; readonly tool: Tool; readonly start: number }
  | { readonly run: string; readonly end: number }

const registryFile = 'runs.jsonl'
const refuse = refusalFor(registryFile)

const startLine = (run: string, tool: Tool, at: Date): string => JSON.stringify({ run, tool, start: at.toISOString() })
const endLine = (run: string, at: Date): string => JSON.stringify({ run, end: at.toISOString() })

const timeOf = (marks: readonly RunMark[], run: string, key: 'start' | 'end'): number | undefined => {
  const mark = marks.find((candidate) => candidate.run === run && key in candidate)
  return mark === undefined ? undefined : Reflect.get(mark, key)
}

// Overlap (docs/technical/decisions/verified-facts.md S17): another run of the same tool in the
// worktree overlaps this one when it started no later than this end and has no end, or ended no
// earlier than this start. Only a run of the same tool writes the same report path (QA-F3 on #131).
// A start with no end blocks, whatever the reason the end never came (ruling 2026-11-29). A run with
// no start of its own overlaps nothing here: overlapOf refuses it before this is asked.
export const overlapsAnother = (marks: readonly RunMark[], run: string, tool: Tool, end: number): boolean => {
  const start = timeOf(marks, run, 'start')
  if (start === undefined) return false
  return marks.some((mark) => {
    if (mark.run === run || !('start' in mark) || mark.tool !== tool || mark.start > end) return false
    const otherEnd = timeOf(marks, mark.run, 'end')
    return otherEnd === undefined || otherEnd >= start
  })
}

// A line is read back only when it is, byte for byte, a line this registry writes.
const markOf = (line: string): RunMark | undefined => {
  try {
    const { run, tool, start, end } = JSON.parse(line)
    const at = new Date(start ?? end)
    if (typeof run !== 'string') return undefined
    if (tools.includes(tool) && line === startLine(run, tool, at)) return { run, tool, start: at.getTime() }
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
  readonly markStart: (home: string, worktree: string, run: string, tool: Tool, at: Date) => ValidationResult
  readonly markEnd: (home: string, worktree: string, run: string, at: Date) => ValidationResult
  readonly overlapOf: (home: string, worktree: string, run: string, tool: Tool, end: Date) => Rejected | undefined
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
    markStart: (home, worktree, run, tool, at) => append(home, worktree, startLine(run, tool, at)),
    markEnd: (home, worktree, run, at) => append(home, worktree, endLine(run, at)),
    overlapOf: (home, worktree, run, tool, end) => {
      const folder = registryOf(home, worktree)
      if (typeof folder !== 'string') return folder
      const file = readContractFile(io, join(folder, registryFile), refuse)
      if ('accepted' in file) return file
      const marks = marksOf(file.text)
      if (marks === undefined) return refuse('holds a line that is not a run mark')
      if (timeOf(marks, run, 'start') === undefined) return refuse('has no start for this run')
      if (marks.filter((mark) => mark.run === run && 'end' in mark).length > 1) return refuse('has already ended')
      return overlapsAnother(marks, run, tool, end.getTime()) ? refuse(`overlaps another ${tool} run`) : undefined
    },
  }
}
