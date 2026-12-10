import { execFile as realExecFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join } from 'node:path'
import type { ExecFile } from '@agent-flow/daemon/snapshot'
import { passingRollupOf } from '../steps/passing-ci.ts'

const headCommit = '678b2c7355d66c094c072c5dcc2cb8ec26d70c68'

// The daemon resolves gh once, when its wiring module loads, and reports gh missing when it finds
// none. This double is evaluated before that module body, so an executable gh that is never run
// (execFile below answers instead) keeps the harness independent of the machine's gh.
const installed = mkdtempSync(join(tmpdir(), 'gh-double-'))
writeFileSync(join(installed, 'gh'), '', { mode: 0o755 })
process.env.PATH = `${installed}${delimiter}${process.env.PATH ?? ''}`
process.on('exit', () => rmSync(installed, { recursive: true, force: true }))

// Each git call the daemon made through this double, for a step that checks how it diffed (out-of-scope S1).
export const gitCalls: { readonly args: readonly string[]; readonly cwd: string }[] = []

// Routed by command: git runs for real, in the sandbox repository a scenario made; gh answers a passing rollup.
export const execFile: ExecFile = (file, args, options, callback) => {
  if (basename(file) !== 'git') {
    callback(null, passingRollupOf(headCommit))
    return undefined
  }
  gitCalls.push({ args, cwd: options.cwd })
  return realExecFile(file, args, options, (error, stdout) => callback(error, stdout))
}
