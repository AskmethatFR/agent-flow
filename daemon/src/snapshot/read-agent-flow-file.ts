import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import type * as NodeFs from 'node:fs'
import { isAbsolute, join, sep } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import type { AgentFlowFile } from '@agent-flow/core/snapshot'
import { realPathOf } from './worktree-root'

export type ReadIo = Pick<
  typeof NodeFs,
  'lstatSync' | 'realpathSync' | 'readlinkSync' | 'openSync' | 'fstatSync' | 'readSync' | 'closeSync'
>

const procDescriptors = '/proc/self/fd'

const procIsAbsent = (io: ReadIo): boolean => {
  try {
    io.lstatSync(procDescriptors)
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
}

const descriptorMoved = (io: ReadIo, fd: number, path: string): boolean => {
  if (procIsAbsent(io)) return false
  try {
    return io.readlinkSync(`${procDescriptors}/${fd}`) !== path
  } catch {
    return true
  }
}

type FileName =
  | 'plan.json'
  | 'decisions.jsonl'
  | 'verified-facts.jsonl'
  | 'requests.jsonl'
  | 'responses.jsonl'
  | 'standard-steps.json'

const readLimits: Record<FileName, number> = {
  'plan.json': 4 * MAX_TEXT_LENGTH,
  'decisions.jsonl': 4 * MAX_TEXT_LENGTH,
  'verified-facts.jsonl': MAX_TEXT_LENGTH,
  'requests.jsonl': MAX_TEXT_LENGTH,
  'responses.jsonl': MAX_TEXT_LENGTH,
  'standard-steps.json': MAX_TEXT_LENGTH,
}
const openFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK

const chunkSize = 64 * 1024

const readBounded = (io: ReadIo, fd: number, limit: number): AgentFlowFile => {
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const wanted = Math.min(chunkSize, limit + 1 - total)
    const chunk = Buffer.allocUnsafe(wanted)
    const count = io.readSync(fd, chunk, 0, wanted, null)
    if (count === 0) break
    total += count
    if (total > limit) return { unavailable: 'too-large' }
    chunks.push(chunk.subarray(0, count))
  }
  return Buffer.concat(chunks).toString('utf8')
}

// The directory must be a real directory at its own real path, so no folder above it is a link.
const readConfinedFile = (io: ReadIo, directory: string, name: FileName): AgentFlowFile => {
  const path = join(directory, name)
  let fd: number | undefined
  try {
    if (!io.lstatSync(directory).isDirectory() || io.realpathSync(directory) !== directory) {
      return { unavailable: 'unreadable' }
    }
    fd = io.openSync(path, openFlags)
    const opened = io.fstatSync(fd)
    const linked = io.lstatSync(path)
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.dev !== linked.dev ||
      opened.ino !== linked.ino ||
      descriptorMoved(io, fd, path)
    ) {
      return { unavailable: 'unreadable' }
    }
    return readBounded(io, fd, readLimits[name])
  } catch (error) {
    return { unavailable: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' }
  } finally {
    if (fd !== undefined) {
      try {
        io.closeSync(fd)
      } catch {}
    }
  }
}

export const readAgentFlowFile = (io: ReadIo, realWorktree: string, name: FileName): AgentFlowFile =>
  readConfinedFile(io, join(realWorktree, '.agent-flow'), name)

// The XDG Base Directory spec: a relative XDG_CONFIG_HOME is invalid and is ignored.
const configHomeOf = (env: Readonly<Record<string, string | undefined>>, home: string): string => {
  const configHome = env.XDG_CONFIG_HOME
  return configHome !== undefined && isAbsolute(configHome) ? configHome : join(home, '.config')
}

export const readStandardSteps = (
  io: ReadIo,
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  realWorktree: string,
): AgentFlowFile => {
  const configHome = configHomeOf(env, home)
  if (!isAbsolute(configHome)) return { unavailable: 'unreadable' }
  const realConfigHome = realPathOf(io, configHome)
  if (realConfigHome === null) return { unavailable: 'missing' }
  // Real paths both: readConfinedFile refuses a link at agent-flow/, so this is the folder it reads.
  const folder = join(realConfigHome, 'agent-flow')
  // An agent writes anywhere in its worktree: a config folder there is not the operator's.
  if (`${folder}${sep}`.startsWith(`${realWorktree}${sep}`)) return { unavailable: 'unreadable' }
  return readConfinedFile(io, folder, 'standard-steps.json')
}

// The record the capture hook keeps of the lines it wrote, in the host state folder it derives the
// same way (capture/shared/src/shared/host-state.ts, verified-facts.md S17), not imported from it.
export const readHostRecord = (io: ReadIo, home: string, realWorktree: string): AgentFlowFile => {
  if (!isAbsolute(home)) return { unavailable: 'unreadable' }
  const realHome = realPathOf(io, home)
  if (realHome === null) return { unavailable: 'missing' }
  const folder = createHash('sha256').update(realWorktree).digest('hex')
  return readConfinedFile(io, join(realHome, '.local', 'state', 'agent-flow', 'worktrees', folder), 'verified-facts.jsonl')
}
