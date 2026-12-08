import { constants } from 'node:fs'
import type * as NodeFs from 'node:fs'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'

export type AppendIo = Pick<
  typeof NodeFs,
  'openSync' | 'readSync' | 'writeSync' | 'closeSync' | 'fstatSync' | 'lstatSync' | 'realpathSync'
>

const newline = 0x0a
// A daemon-local copy of capture/shared's confined append (the daemon may not import capture),
// held to the daemon's own mutation bar. No O_CREAT race lock: the daemon is the only writer.
const openFlags =
  constants.O_RDWR |
  constants.O_APPEND |
  constants.O_CREAT |
  constants.O_NOFOLLOW |
  constants.O_NONBLOCK

const separatorNeeded = (io: AppendIo, fd: number, size: number): boolean => {
  if (size === 0) return false
  const last = Buffer.alloc(1)
  io.readSync(fd, last, 0, 1, size - 1)
  return last[0] !== newline
}

// True when the line was appended. A refusal writes no byte, with two exceptions: a write that fails
// midway can leave a partial line (the next append starts on its own line), and a folder swapped for a
// link between the first check and the open can leave an empty responses.jsonl in the link target,
// since O_CREAT made it before the later checks refuse the write (Node has no openat).
export const appendResponse = (io: AppendIo, directory: string, path: string, line: string): boolean => {
  let fd: number | undefined
  try {
    // The folder must be a real directory at its own real path, so no folder above it is a link.
    if (!io.lstatSync(directory).isDirectory() || io.realpathSync(directory) !== directory) return false
    fd = io.openSync(path, openFlags, 0o666)
    const stats = io.fstatSync(fd)
    if (!stats.isFile() || stats.nlink !== 1) return false
    // The folder may have become a link after the first check: the open would then have followed it.
    if (io.realpathSync(directory) !== directory) return false
    const linked = io.lstatSync(path)
    if (linked.dev !== stats.dev || linked.ino !== stats.ino) return false
    const prefix = separatorNeeded(io, fd, stats.size) ? '\n' : ''
    const bytes = Buffer.from(`${prefix}${line}\n`)
    if (stats.size + bytes.length > MAX_TEXT_LENGTH) return false
    let offset = 0
    while (offset < bytes.length) offset += io.writeSync(fd, bytes, offset)
    return true
  } catch {
    return false
  } finally {
    if (fd !== undefined) {
      try {
        io.closeSync(fd)
      } catch {}
    }
  }
}
