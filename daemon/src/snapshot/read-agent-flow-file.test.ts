import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_TEXT_LENGTH } from '@agent-flow/core/contracts'
import { readAgentFlowFile, readAnswerRecord, readHostRecord, readStandardSteps } from './read-agent-flow-file'
import type { ReadIo } from './read-agent-flow-file'

const cap = 4 * MAX_TEXT_LENGTH
const realIo: ReadIo = fs

let root: string
let planPath: string

const directoryOf = (): string => join(root, '.agent-flow')

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'read-agent-flow-')))
  planPath = join(directoryOf(), 'plan.json')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const withPlan = (text: string | Buffer): void => {
  mkdirSync(directoryOf(), { recursive: true })
  writeFileSync(planPath, text)
}

const read = (io: ReadIo = realIo) => readAgentFlowFile(io, root, 'plan.json')

const failingWith = (code: string) => (): never => {
  throw Object.assign(new Error(code), { code })
}

const probingProcWith = (probe: () => void): ReadIo['lstatSync'] =>
  ((path: fs.PathLike, ...rest: unknown[]) => {
    if (String(path) === '/proc/self/fd') {
      probe()
      return fs.lstatSync(root)
    }
    return (fs.lstatSync as (p: fs.PathLike, ...r: unknown[]) => fs.Stats)(path, ...rest)
  }) as ReadIo['lstatSync']

const procPresent = probingProcWith(() => {})

describe('readAgentFlowFile', () => {
  it('returns the text of a regular file', () => {
    withPlan('{"issue":"#1"}')
    expect(read()).toBe('{"issue":"#1"}')
  })

  it('decodes multi-byte text', () => {
    withPlan('héllo ✓')
    expect(read()).toBe('héllo ✓')
  })

  it('reads a file delivered in short chunks', () => {
    withPlan('abcdefghij')
    const chunked: ReadIo = {
      ...realIo,
      readSync: ((fd, buffer, offset, length, position) =>
        fs.readSync(fd, buffer, offset, Math.min(length, 3), position)) as ReadIo['readSync'],
    }
    expect(read(chunked)).toBe('abcdefghij')
  })

  it('accepts a file of exactly the cap', () => {
    withPlan(Buffer.alloc(cap, 0x61))
    const text = read()
    expect(typeof text === 'string' && text.length).toBe(cap)
  })

  it('refuses a file one byte over the cap as too-large', () => {
    withPlan(Buffer.alloc(cap + 1, 0x61))
    expect(read()).toEqual({ unavailable: 'too-large' })
  })

  describe('the fact file', () => {
    const factsPath = (): string => join(directoryOf(), 'verified-facts.jsonl')
    const withFacts = (text: Buffer): void => {
      mkdirSync(directoryOf(), { recursive: true })
      writeFileSync(factsPath(), text)
    }
    const readFacts = (io: ReadIo = realIo) => readAgentFlowFile(io, root, 'verified-facts.jsonl')

    it('reads a file of exactly MAX_TEXT_LENGTH bytes whole', () => {
      withFacts(Buffer.alloc(MAX_TEXT_LENGTH, 0x61))
      const text = readFacts()
      expect(typeof text === 'string' && text.length).toBe(MAX_TEXT_LENGTH)
    })

    it('refuses a file of MAX_TEXT_LENGTH + 1 bytes as too-large', () => {
      withFacts(Buffer.alloc(MAX_TEXT_LENGTH + 1, 0x61))
      expect(readFacts()).toEqual({ unavailable: 'too-large' })
    })

    it('reads at most MAX_TEXT_LENGTH + 1 bytes of a 3 MiB file', () => {
      withFacts(Buffer.alloc(3 * 1024 * 1024, 0x61))
      let delivered = 0
      let asked = 0
      const spying: ReadIo = {
        ...realIo,
        readSync: ((fd, buffer, offset, length, position) => {
          asked += length
          const count = fs.readSync(fd, buffer, offset, length, position)
          delivered += count
          return count
        }) as ReadIo['readSync'],
      }
      expect(readFacts(spying)).toEqual({ unavailable: 'too-large' })
      expect(delivered).toBe(MAX_TEXT_LENGTH + 1)
      expect(asked).toBe(MAX_TEXT_LENGTH + 1)
    })
  })

  describe('the requests file', () => {
    const requestsPath = (): string => join(directoryOf(), 'requests.jsonl')
    const withRequests = (text: Buffer): void => {
      mkdirSync(directoryOf(), { recursive: true })
      writeFileSync(requestsPath(), text)
    }
    const readRequests = () => readAgentFlowFile(realIo, root, 'requests.jsonl')

    it('reads a file of exactly MAX_TEXT_LENGTH bytes whole', () => {
      withRequests(Buffer.alloc(MAX_TEXT_LENGTH, 0x61))
      const text = readRequests()
      expect(typeof text === 'string' && text.length).toBe(MAX_TEXT_LENGTH)
    })

    it('refuses a file of MAX_TEXT_LENGTH + 1 bytes as too-large', () => {
      withRequests(Buffer.alloc(MAX_TEXT_LENGTH + 1, 0x61))
      expect(readRequests()).toEqual({ unavailable: 'too-large' })
    })

    it('reports a symlinked requests.jsonl as unreadable', () => {
      mkdirSync(directoryOf())
      writeFileSync(join(root, 'elsewhere.jsonl'), 'secret')
      symlinkSync(join(root, 'elsewhere.jsonl'), requestsPath())
      expect(readRequests()).toEqual({ unavailable: 'unreadable' })
    })
  })

  describe('the responses file', () => {
    const withResponses = (text: Buffer): void => {
      mkdirSync(directoryOf(), { recursive: true })
      writeFileSync(join(directoryOf(), 'responses.jsonl'), text)
    }
    const readResponses = () => readAgentFlowFile(realIo, root, 'responses.jsonl')

    it('reads a file of exactly MAX_TEXT_LENGTH bytes whole', () => {
      withResponses(Buffer.alloc(MAX_TEXT_LENGTH, 0x61))
      const text = readResponses()
      expect(typeof text === 'string' && text.length).toBe(MAX_TEXT_LENGTH)
    })

    it('refuses a file of MAX_TEXT_LENGTH + 1 bytes as too-large', () => {
      withResponses(Buffer.alloc(MAX_TEXT_LENGTH + 1, 0x61))
      expect(readResponses()).toEqual({ unavailable: 'too-large' })
    })
  })

  it('reports a missing .agent-flow directory as missing', () => {
    expect(read()).toEqual({ unavailable: 'missing' })
  })

  it('reports a missing file as missing', () => {
    mkdirSync(directoryOf())
    expect(read()).toEqual({ unavailable: 'missing' })
  })

  it('reports a .agent-flow that is a regular file as unreadable', () => {
    writeFileSync(directoryOf(), 'x')
    expect(read()).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a symlinked .agent-flow as unreadable', () => {
    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'plan.json'), 'secret')
    symlinkSync(outside, directoryOf())
    expect(read()).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a directory whose real path differs as unreadable', () => {
    withPlan('real')
    const moved: ReadIo = { ...realIo, realpathSync: (() => join(root, 'elsewhere')) as unknown as ReadIo['realpathSync'] }
    expect(read(moved)).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a symlinked plan.json as unreadable', () => {
    mkdirSync(directoryOf())
    writeFileSync(join(root, 'elsewhere.json'), 'secret')
    symlinkSync(join(root, 'elsewhere.json'), planPath)
    expect(read()).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a hard-linked plan.json as unreadable', () => {
    withPlan('real')
    linkSync(planPath, join(root, 'second-name'))
    expect(read()).toEqual({ unavailable: 'unreadable' })
  })

  it('does not allocate the whole cap for a small file', () => {
    withPlan('tiny')
    const sizes: number[] = []
    const spying: ReadIo = {
      ...realIo,
      readSync: ((fd, buffer, offset, length, position) => {
        sizes.push(length)
        return fs.readSync(fd, buffer, offset, length, position)
      }) as ReadIo['readSync'],
    }
    expect(read(spying)).toBe('tiny')
    expect(Math.max(...sizes)).toBeLessThan(cap)
  })

  it('reports a directory named plan.json as unreadable', () => {
    mkdirSync(planPath, { recursive: true })
    expect(read()).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a FIFO named plan.json as unreadable without blocking', () => {
    mkdirSync(directoryOf())
    execFileSync('mkfifo', [planPath])
    expect(read()).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a file swapped between lstat and open as unreadable', () => {
    withPlan('real')
    const swapped: ReadIo = {
      ...realIo,
      lstatSync: ((path: fs.PathLike, ...rest: unknown[]) => {
        const stats = (fs.lstatSync as (p: fs.PathLike, ...r: unknown[]) => fs.Stats)(path, ...rest)
        return String(path) === planPath ? Object.assign(Object.create(stats), { ino: stats.ino + 1 }) : stats
      }) as ReadIo['lstatSync'],
    }
    expect(read(swapped)).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a device mismatch as unreadable', () => {
    withPlan('real')
    const swapped: ReadIo = {
      ...realIo,
      lstatSync: ((path: fs.PathLike, ...rest: unknown[]) => {
        const stats = (fs.lstatSync as (p: fs.PathLike, ...r: unknown[]) => fs.Stats)(path, ...rest)
        return String(path) === planPath ? Object.assign(Object.create(stats), { dev: stats.dev + 1 }) : stats
      }) as ReadIo['lstatSync'],
    }
    expect(read(swapped)).toEqual({ unavailable: 'unreadable' })
  })

  it('reports a descriptor whose real path is not the requested file as unreadable', () => {
    withPlan('real')
    const swapped: ReadIo = {
      ...realIo,
      lstatSync: procPresent,
      readlinkSync: (() => join(root, 'elsewhere.json')) as unknown as ReadIo['readlinkSync'],
    }
    expect(read(swapped)).toEqual({ unavailable: 'unreadable' })
  })

  it('refuses the read when the descriptor path cannot be resolved', () => {
    withPlan('real')
    const unresolvable: ReadIo = {
      ...realIo,
      lstatSync: procPresent,
      readlinkSync: failingWith('ENOENT') as unknown as ReadIo['readlinkSync'],
    }
    expect(read(unresolvable)).toEqual({ unavailable: 'unreadable' })
  })

  it('fails closed when probing /proc is denied rather than treating /proc as absent', () => {
    withPlan('real')
    const masked: ReadIo = {
      ...realIo,
      lstatSync: probingProcWith(failingWith('EACCES')),
      readlinkSync: failingWith('EACCES') as unknown as ReadIo['readlinkSync'],
    }
    expect(read(masked)).toEqual({ unavailable: 'unreadable' })
  })

  it.skipIf(!fs.existsSync('/proc/self/fd'))(
    'refuses a .agent-flow replaced by a symlink before the open: real rename(2) + symlink(2) against the real /proc/self/fd link',
    () => {
      withPlan('real')
      const outside = join(root, 'outside')
      mkdirSync(outside)
      writeFileSync(join(outside, 'plan.json'), 'outside secret')
      const racing: ReadIo = {
        ...realIo,
        openSync: ((path: fs.PathLike, flag: number) => {
          fs.renameSync(directoryOf(), join(root, 'moved'))
          fs.symlinkSync(outside, directoryOf())
          return fs.openSync(path, flag)
        }) as ReadIo['openSync'],
      }
      const result = read(racing)
      expect(result).toEqual({ unavailable: 'unreadable' })
      expect(JSON.stringify(result)).not.toContain('outside secret')
    },
  )

  it('reads normally on a host without /proc; it does not cover the swap race', () => {
    withPlan('real')
    const noProc: ReadIo = {
      ...realIo,
      lstatSync: probingProcWith(failingWith('ENOENT')),
      readlinkSync: failingWith('ENOENT') as unknown as ReadIo['readlinkSync'],
    }
    expect(read(noProc)).toBe('real')
  })

  it('asks for the real path of the descriptor it opened', () => {
    withPlan('real')
    const opened: number[] = []
    const asked: string[] = []
    const spying: ReadIo = {
      ...realIo,
      lstatSync: procPresent,
      openSync: ((path: fs.PathLike, flag: number) => {
        const fd = fs.openSync(path, flag)
        opened.push(fd)
        return fd
      }) as ReadIo['openSync'],
      readlinkSync: ((path: fs.PathLike) => {
        asked.push(String(path))
        return planPath
      }) as unknown as ReadIo['readlinkSync'],
    }
    expect(read(spying)).toBe('real')
    expect(asked).toEqual([`/proc/self/fd/${opened[0]}`])
  })

  it('reports a read error as unreadable and still closes the descriptor', () => {
    withPlan('real')
    const closed: number[] = []
    const failing: ReadIo = {
      ...realIo,
      readSync: () => {
        throw Object.assign(new Error('EIO'), { code: 'EIO' })
      },
      closeSync: (fd) => {
        closed.push(fd)
        fs.closeSync(fd)
      },
    }
    expect(read(failing)).toEqual({ unavailable: 'unreadable' })
    expect(closed).toHaveLength(1)
  })

  it('reports a file vanishing during the read as missing', () => {
    withPlan('real')
    const vanishing: ReadIo = {
      ...realIo,
      readSync: () => {
        throw Object.assign(new Error('gone'), { code: 'ENOENT' })
      },
    }
    expect(read(vanishing)).toEqual({ unavailable: 'missing' })
  })

  it('reports an open error other than ENOENT as unreadable and closes nothing', () => {
    withPlan('real')
    const closed: number[] = []
    const denied: ReadIo = {
      ...realIo,
      openSync: () => {
        throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      },
      closeSync: (fd) => {
        closed.push(fd)
      },
    }
    expect(read(denied)).toEqual({ unavailable: 'unreadable' })
    expect(closed).toEqual([])
  })

  it('opens read-only, no-follow and non-blocking', () => {
    withPlan('real')
    const flags: number[] = []
    const spying: ReadIo = {
      ...realIo,
      openSync: ((path: fs.PathLike, flag: number) => {
        flags.push(flag)
        return fs.openSync(path, flag)
      }) as ReadIo['openSync'],
    }
    read(spying)
    expect(flags).toEqual([fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK])
  })

  describe('the host record', () => {
    const home = (): string => join(root, 'home')
    const worktreeNamed = (name: string): string => {
      mkdirSync(join(root, name), { recursive: true })
      return join(root, name)
    }
    const stateFolderOf = (realHome: string, worktree: string): string =>
      join(realHome, '.local/state/agent-flow/worktrees', createHash('sha256').update(worktree).digest('hex'))
    const withRecord = (worktree: string, text: string | Buffer, realHome = home()): void => {
      mkdirSync(stateFolderOf(realHome, worktree), { recursive: true })
      writeFileSync(join(stateFolderOf(realHome, worktree), 'verified-facts.jsonl'), text)
    }

    it("returns the text of the worktree's record in the host state folder, not another worktree's", () => {
      const worktree = worktreeNamed('a')
      withRecord(worktree, 'line of a\n')
      withRecord(worktreeNamed('b'), 'line of b\n')
      expect(readHostRecord(realIo, home(), worktree)).toBe('line of a\n')
    })

    it('resolves a linked home to its real path first', () => {
      const worktree = worktreeNamed('a')
      const realHome = join(root, 'real-home')
      withRecord(worktree, 'line\n', realHome)
      symlinkSync(realHome, home())
      expect(readHostRecord(realIo, home(), worktree)).toBe('line\n')
    })

    it('refuses a relative home as unreadable, before resolving any path', () => {
      const resolved: string[] = []
      const spying: ReadIo = {
        ...realIo,
        realpathSync: ((path: fs.PathLike) => {
          resolved.push(String(path))
          return fs.realpathSync(path)
        }) as ReadIo['realpathSync'],
      }
      expect(readHostRecord(spying, 'home', worktreeNamed('a'))).toEqual({ unavailable: 'unreadable' })
      expect(resolved).toEqual([])
    })

    it.each([
      ['the home', () => {}],
      ['the state folder', () => mkdirSync(home())],
      ['the record', (worktree: string) => mkdirSync(stateFolderOf(home(), worktree), { recursive: true })],
    ])('reports a missing record as missing when %s does not exist', (_name, prepare) => {
      const worktree = worktreeNamed('a')
      prepare(worktree)
      expect(readHostRecord(realIo, home(), worktree)).toEqual({ unavailable: 'missing' })
    })

    it('reports a linked state folder as unreadable', () => {
      const worktree = worktreeNamed('a')
      const outside = join(root, 'outside')
      mkdirSync(outside)
      writeFileSync(join(outside, 'verified-facts.jsonl'), 'forged\n')
      mkdirSync(join(stateFolderOf(home(), worktree), '..'), { recursive: true })
      symlinkSync(outside, stateFolderOf(home(), worktree))
      expect(readHostRecord(realIo, home(), worktree)).toEqual({ unavailable: 'unreadable' })
    })

    it('reports a state folder reached through a linked .local as unreadable', () => {
      const worktree = worktreeNamed('a')
      withRecord(worktree, 'forged\n', join(root, 'outside'))
      mkdirSync(home())
      symlinkSync(join(root, 'outside', '.local'), join(home(), '.local'))
      expect(readHostRecord(realIo, home(), worktree)).toEqual({ unavailable: 'unreadable' })
    })

    it('reports a linked record as unreadable', () => {
      const worktree = worktreeNamed('a')
      writeFileSync(join(root, 'forged.jsonl'), 'forged\n')
      mkdirSync(stateFolderOf(home(), worktree), { recursive: true })
      symlinkSync(join(root, 'forged.jsonl'), join(stateFolderOf(home(), worktree), 'verified-facts.jsonl'))
      expect(readHostRecord(realIo, home(), worktree)).toEqual({ unavailable: 'unreadable' })
    })

    // drift-approval.md: the answer record sits beside the capture record, in the same host state folder.
    it("returns the text of the worktree's answer record, not its capture record nor another worktree's", () => {
      const worktree = worktreeNamed('a')
      withRecord(worktree, 'capture line\n')
      writeFileSync(join(stateFolderOf(home(), worktree), 'answers.jsonl'), 'answer of a\n')
      const other = worktreeNamed('b')
      withRecord(other, 'capture line\n')
      writeFileSync(join(stateFolderOf(home(), other), 'answers.jsonl'), 'answer of b\n')
      expect(readAnswerRecord(realIo, home(), worktree)).toBe('answer of a\n')
    })

    // An agent writes anywhere in its worktree: a host state folder there is not the host's (drift-approval.md).
    it('refuses both records as unreadable when the host state folder lies inside the real worktree', () => {
      const worktree = worktreeNamed('a')
      const inside = join(worktree, 'home')
      withRecord(worktree, 'capture line\n', inside)
      writeFileSync(join(stateFolderOf(inside, worktree), 'answers.jsonl'), 'answer line\n')
      expect(readHostRecord(realIo, inside, worktree)).toEqual({ unavailable: 'unreadable' })
      expect(readAnswerRecord(realIo, inside, worktree)).toEqual({ unavailable: 'unreadable' })
    })

    it("reads the record of a home beside the worktree whose path only starts with the worktree's", () => {
      const worktree = worktreeNamed('a')
      const beside = join(root, 'a-home')
      withRecord(worktree, 'capture line\n', beside)
      expect(readHostRecord(realIo, beside, worktree)).toBe('capture line\n')
    })

    it('reads a record of MAX_TEXT_LENGTH bytes whole and refuses one byte more as too-large', () => {
      const worktree = worktreeNamed('a')
      withRecord(worktree, Buffer.alloc(MAX_TEXT_LENGTH, 0x61))
      const text = readHostRecord(realIo, home(), worktree)
      expect(typeof text === 'string' && text.length).toBe(MAX_TEXT_LENGTH)
      withRecord(worktree, Buffer.alloc(MAX_TEXT_LENGTH + 1, 0x61))
      expect(readHostRecord(realIo, home(), worktree)).toEqual({ unavailable: 'too-large' })
    })
  })

  describe('the standard steps file', () => {
    const home = (): string => join(root, 'home')
    const configHome = (): string => join(root, 'config')
    const worktree = (): string => join(root, 'worktree')
    const withStandardSteps = (folder: string, text: string | Buffer): void => {
      mkdirSync(join(folder, 'agent-flow'), { recursive: true })
      writeFileSync(join(folder, 'agent-flow', 'standard-steps.json'), text)
    }

    it('reads agent-flow/standard-steps.json under XDG_CONFIG_HOME', () => {
      withStandardSteps(configHome(), '{"titles":["Documentation capture"]}')
      withStandardSteps(join(home(), '.config'), 'the default folder')
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: configHome() }, home(), worktree())).toBe(
        '{"titles":["Documentation capture"]}',
      )
    })

    // The XDG Base Directory spec: a relative XDG_CONFIG_HOME is invalid and is ignored.
    it.each([
      ['unset', {}],
      ['empty', { XDG_CONFIG_HOME: '' }],
      ['relative', { XDG_CONFIG_HOME: 'config' }],
    ])('reads it under <home>/.config when XDG_CONFIG_HOME is %s', (_, env) => {
      withStandardSteps(join(home(), '.config'), '{"titles":[]}')
      expect(readStandardSteps(realIo, env, home(), worktree())).toBe('{"titles":[]}')
    })

    it('resolves a linked config home to its real path first', () => {
      withStandardSteps(join(root, 'real-config'), '{"titles":[]}')
      symlinkSync(join(root, 'real-config'), configHome())
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: configHome() }, home(), worktree())).toBe('{"titles":[]}')
    })

    it('refuses a relative home as unreadable when XDG_CONFIG_HOME is unset, before resolving any path', () => {
      const resolved: string[] = []
      const spying: ReadIo = {
        ...realIo,
        realpathSync: ((path: fs.PathLike) => {
          resolved.push(String(path))
          return fs.realpathSync(path)
        }) as ReadIo['realpathSync'],
      }
      expect(readStandardSteps(spying, {}, 'home', worktree())).toEqual({ unavailable: 'unreadable' })
      expect(resolved).toEqual([])
    })

    it.each([
      ['the config home', () => {}],
      ['the agent-flow folder', () => mkdirSync(configHome())],
      ['the file', () => mkdirSync(join(configHome(), 'agent-flow'), { recursive: true })],
    ])('reports a missing file as missing when %s does not exist', (_name, prepare) => {
      prepare()
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: configHome() }, home(), worktree())).toEqual({ unavailable: 'missing' })
    })

    it('reports a linked agent-flow folder as unreadable', () => {
      withStandardSteps(join(root, 'outside'), '{"titles":["Forged"]}')
      mkdirSync(configHome())
      symlinkSync(join(root, 'outside', 'agent-flow'), join(configHome(), 'agent-flow'))
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: configHome() }, home(), worktree())).toEqual({ unavailable: 'unreadable' })
    })

    // An agent can write anywhere in its worktree: a config folder there is not the operator's.
    it.each([
      ['a folder of the worktree', () => join(worktree(), '.config')],
      ['a link to a folder of the worktree', () => {
        mkdirSync(join(worktree(), '.config'), { recursive: true })
        symlinkSync(join(worktree(), '.config'), configHome())
        return configHome()
      }],
    ])('reports the file as unreadable when the config home is %s', (_, configHomeOf) => {
      withStandardSteps(join(worktree(), '.config'), '{"titles":["Forged"]}')
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: configHomeOf() }, home(), worktree())).toEqual({
        unavailable: 'unreadable',
      })
    })

    it('reports the file as unreadable when its agent-flow folder is the worktree itself', () => {
      const agentFlowWorktree = join(root, 'agent-flow')
      withStandardSteps(root, '{"titles":["Forged"]}')
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: root }, home(), agentFlowWorktree)).toEqual({
        unavailable: 'unreadable',
      })
    })

    it('reads the file when the config home only shares a name prefix with the worktree', () => {
      withStandardSteps(`${worktree()}-config`, '{"titles":[]}')
      expect(readStandardSteps(realIo, { XDG_CONFIG_HOME: `${worktree()}-config` }, home(), worktree())).toBe(
        '{"titles":[]}',
      )
    })

    it('reads a file of MAX_TEXT_LENGTH bytes whole and refuses one byte more as too-large', () => {
      const env = { XDG_CONFIG_HOME: configHome() }
      withStandardSteps(configHome(), Buffer.alloc(MAX_TEXT_LENGTH, 0x61))
      const text = readStandardSteps(realIo, env, home(), worktree())
      expect(typeof text === 'string' && text.length).toBe(MAX_TEXT_LENGTH)
      withStandardSteps(configHome(), Buffer.alloc(MAX_TEXT_LENGTH + 1, 0x61))
      expect(readStandardSteps(realIo, env, home(), worktree())).toEqual({ unavailable: 'too-large' })
    })
  })

  it('returns the text even when closing the descriptor fails', () => {
    withPlan('real')
    const noisy: ReadIo = {
      ...realIo,
      closeSync: (fd) => {
        fs.closeSync(fd)
        throw new Error('EIO')
      },
    }
    expect(read(noisy)).toBe('real')
  })
})
