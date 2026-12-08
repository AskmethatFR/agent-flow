import {
  closeSync,
  existsSync,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendResponse } from './append-response'
import type { AppendIo } from './append-response'

const realIo: AppendIo = { openSync, readSync, writeSync, closeSync, fstatSync, lstatSync, realpathSync }

let root: string
let directory: string
let path: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'append-response-')))
  directory = join(root, '.agent-flow')
  path = join(directory, 'responses.jsonl')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

// A file of exactly `size` bytes ending with a newline, as the writer leaves it.
const fileOfSize = (size: number): void => writeFileSync(path, `${'x'.repeat(size - 1)}\n`)

describe('appendResponse', () => {
  beforeEach(() => mkdirSync(directory))

  it('creates an absent file holding the line and a newline', () => {
    expect(appendResponse(realIo, directory, path, 'one')).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('one\n')
  })

  it('appends after the existing lines', () => {
    writeFileSync(path, 'one\n')
    expect(appendResponse(realIo, directory, path, 'two')).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('one\ntwo\n')
  })

  it('starts on a new line when the last existing line has no newline', () => {
    writeFileSync(path, 'one')
    expect(appendResponse(realIo, directory, path, 'two')).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('one\ntwo\n')
  })

  it('refuses a symlinked file and leaves its target unchanged', () => {
    const outside = join(root, 'outside.jsonl')
    writeFileSync(outside, 'secret\n')
    symlinkSync(outside, path)

    expect(appendResponse(realIo, directory, path, 'one')).toBe(false)
    expect(readFileSync(outside, 'utf8')).toBe('secret\n')
  })

  // O_NOFOLLOW itself: a link to an existing file is also refused by the later lstat identity check,
  // but a dangling link is only stopped at the open, since O_CREAT would otherwise create the target.
  it('refuses a dangling symlink and creates nothing at its target', () => {
    const outside = join(root, 'outside.jsonl')
    symlinkSync(outside, path)

    expect(appendResponse(realIo, directory, path, 'one')).toBe(false)
    expect(existsSync(outside)).toBe(false)
  })

  it('refuses a file with a second hard link and leaves it unchanged', () => {
    const other = join(root, 'other.jsonl')
    writeFileSync(other, 'secret\n')
    linkSync(other, path)

    expect(appendResponse(realIo, directory, path, 'one')).toBe(false)
    expect(readFileSync(other, 'utf8')).toBe('secret\n')
  })

  it('refuses a target that is not a regular file', () => {
    const notAFile: AppendIo = {
      ...realIo,
      fstatSync: ((fd: number) => Object.assign(Object.create(fstatSync(fd)), { isFile: () => false })) as typeof fstatSync,
    }

    expect(appendResponse(notAFile, directory, path, 'one')).toBe(false)
    expect(readFileSync(path, 'utf8')).toBe('')
  })

  it('refuses whole when the path no longer names the file it opened', () => {
    writeFileSync(path, 'one\n')
    const swapped: AppendIo = {
      ...realIo,
      lstatSync: ((target: string) => {
        const stats = lstatSync(target)
        return Object.assign(Object.create(stats), { ino: stats.ino + 1 })
      }) as typeof lstatSync,
    }

    expect(appendResponse(swapped, directory, path, 'two')).toBe(false)
    expect(readFileSync(path, 'utf8')).toBe('one\n')
  })

  it('refuses a file on another device than the path names', () => {
    writeFileSync(path, 'one\n')
    const moved: AppendIo = {
      ...realIo,
      lstatSync: ((target: string) => {
        const stats = lstatSync(target)
        return Object.assign(Object.create(stats), { dev: stats.dev + 1 })
      }) as typeof lstatSync,
    }

    expect(appendResponse(moved, directory, path, 'two')).toBe(false)
    expect(readFileSync(path, 'utf8')).toBe('one\n')
  })

  describe('the .agent-flow folder', () => {
    it('refuses a symlinked folder and writes nothing in its target', () => {
      rmSync(directory, { recursive: true })
      const elsewhere = join(root, 'elsewhere')
      mkdirSync(elsewhere)
      symlinkSync(elsewhere, directory)

      expect(appendResponse(realIo, directory, path, 'one')).toBe(false)
      expect(existsSync(join(elsewhere, 'responses.jsonl'))).toBe(false)
    })

    it('refuses a folder below a symlinked folder', () => {
      const elsewhere = join(root, 'elsewhere')
      mkdirSync(join(elsewhere, '.agent-flow'), { recursive: true })
      const link = join(root, 'link')
      symlinkSync(elsewhere, link)
      const through = join(link, '.agent-flow')

      expect(appendResponse(realIo, through, join(through, 'responses.jsonl'), 'one')).toBe(false)
      expect(existsSync(join(elsewhere, '.agent-flow', 'responses.jsonl'))).toBe(false)
    })

    it('refuses whole when the folder turns into a link between the check and the open', () => {
      writeFileSync(path, 'one\n')
      let calls = 0
      const swapped: AppendIo = {
        ...realIo,
        realpathSync: ((target: string) => (++calls === 1 ? realpathSync(target) : join(root, 'elsewhere'))) as typeof realpathSync,
      }

      expect(appendResponse(swapped, directory, path, 'two')).toBe(false)
      expect(readFileSync(path, 'utf8')).toBe('one\n')
    })

    it('refuses a folder that is a file', () => {
      rmSync(directory, { recursive: true })
      writeFileSync(directory, 'not a folder')

      expect(appendResponse(realIo, directory, path, 'one')).toBe(false)
    })

    it('refuses an absent folder and creates nothing', () => {
      rmSync(directory, { recursive: true })

      expect(appendResponse(realIo, directory, path, 'one')).toBe(false)
      expect(existsSync(directory)).toBe(false)
    })
  })

  describe('size ceiling', () => {
    const line = 'y'.repeat(99)
    const lineBytes = Buffer.byteLength(line) + 1

    it('accepts an append that brings the file exactly to MAX_TEXT_LENGTH', () => {
      fileOfSize(MAX_TEXT_LENGTH - lineBytes)

      expect(appendResponse(realIo, directory, path, line)).toBe(true)
      expect(statSync(path).size).toBe(MAX_TEXT_LENGTH)
    })

    it('refuses whole an append that would pass MAX_TEXT_LENGTH by one byte, the file byte-identical', () => {
      fileOfSize(MAX_TEXT_LENGTH - lineBytes + 1)
      const before = readFileSync(path)

      expect(appendResponse(realIo, directory, path, line)).toBe(false)
      expect(readFileSync(path).equals(before)).toBe(true)
    })

    it('counts the newline it must add before the line', () => {
      writeFileSync(path, 'x'.repeat(MAX_TEXT_LENGTH - lineBytes))

      expect(appendResponse(realIo, directory, path, line)).toBe(false)
      expect(statSync(path).size).toBe(MAX_TEXT_LENGTH - lineBytes)
    })
  })

  it('writes the whole line when the writes come back one byte at a time', () => {
    const oneByteWrites: AppendIo = {
      ...realIo,
      writeSync: ((fd: number, buffer: NodeJS.ArrayBufferView, offset: number) =>
        writeSync(fd, buffer, offset, 1)) as unknown as typeof writeSync,
    }

    expect(appendResponse(oneByteWrites, directory, path, 'one')).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('one\n')
  })

  // A write that throws after a partial write leaves a partial line with no newline: pinned, not
  // repaired. The next append starts on its own line and responses.jsonl validation refuses the partial.
  it('refuses when a write throws after a partial write, leaving the partial line', () => {
    const failingAfterOneByte: AppendIo = {
      ...realIo,
      writeSync: ((fd: number, buffer: NodeJS.ArrayBufferView, offset: number) => {
        writeSync(fd, buffer, offset, 1)
        throw new Error('disk full')
      }) as unknown as typeof writeSync,
    }

    expect(appendResponse(failingAfterOneByte, directory, path, 'one')).toBe(false)
    expect(readFileSync(path, 'utf8')).toBe('o')
  })

  describe('closing the file it opened', () => {
    const closing = (opened: number[], closed: number[]): AppendIo => ({
      ...realIo,
      openSync: ((...args: Parameters<typeof openSync>) => {
        const fd = openSync(...args)
        opened.push(fd)
        return fd
      }) as typeof openSync,
      closeSync: ((fd: number) => {
        closed.push(fd)
        closeSync(fd)
      }) as typeof closeSync,
    })

    it.each([
      ['appends', () => undefined],
      ['refuses a line over the ceiling', () => fileOfSize(MAX_TEXT_LENGTH)],
    ])('closes that file once when it %s', (_name, prepare) => {
      prepare()
      const opened: number[] = []
      const closed: number[] = []

      appendResponse(closing(opened, closed), directory, path, 'one')

      expect(opened).toHaveLength(1)
      expect(closed).toEqual(opened)
    })

    it('closes nothing when it never opened a file', () => {
      rmSync(directory, { recursive: true })
      const opened: number[] = []
      const closed: number[] = []

      appendResponse(closing(opened, closed), directory, path, 'one')

      expect(opened).toEqual([])
      expect(closed).toEqual([])
    })
  })

  it('still reports the append when closing the file fails', () => {
    const failingClose: AppendIo = {
      ...realIo,
      closeSync: ((fd: number) => {
        closeSync(fd)
        throw new Error('close failed')
      }) as typeof closeSync,
    }

    expect(appendResponse(failingClose, directory, path, 'one')).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('one\n')
  })
})
