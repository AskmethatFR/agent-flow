import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isMissing, refusalFor } from './confinement'
import { existingHostStateFolder, hostStateFolder } from './host-state'

const refuse = refusalFor('runs.jsonl')
const segments = ['.local', 'state', 'agent-flow', 'worktrees'] as const

let root: string
let home: string
const worktree = '/srv/worktrees/a'
const name = createHash('sha256').update(worktree).digest('hex')
const chain = () => [...segments, name].map((_, index, all) => join(home, ...all.slice(0, index + 1)))

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'host-state-')))
  home = join(root, 'home')
  mkdirSync(home)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('hostStateFolder', () => {
  it('creates the folder of the worktree, named by the sha256 of its realpath, each folder of the chain 0700', () => {
    expect(hostStateFolder(home, worktree, refuse)).toBe(join(home, '.local/state/agent-flow/worktrees', name))
    expect(chain().map((folder) => statSync(folder).mode & 0o777)).toEqual([0o700, 0o700, 0o700, 0o700, 0o700])
  })

  it('names another worktree another folder', () => {
    expect(hostStateFolder(home, '/srv/worktrees/b', refuse)).not.toBe(hostStateFolder(home, worktree, refuse))
  })

  it('keeps the folders already there as they are', () => {
    mkdirSync(join(home, '.local/state'), { recursive: true, mode: 0o755 })
    expect(hostStateFolder(home, worktree, refuse)).toBe(join(home, '.local/state/agent-flow/worktrees', name))
    expect(statSync(join(home, '.local/state')).mode & 0o777).toBe(0o755)
    expect(hostStateFolder(home, worktree, refuse)).toBe(join(home, '.local/state/agent-flow/worktrees', name))
  })

  it.each([0, 1, 2, 3, 4])('refuses a link at folder %i of the chain and creates nothing at its target', (index) => {
    const target = join(root, 'target')
    mkdirSync(target)
    const folders = chain()
    mkdirSync(folders[index]!, { recursive: true })
    rmSync(folders[index]!, { recursive: true })
    symlinkSync(target, folders[index]!)
    const label = [...segments, name][index]
    expect(hostStateFolder(home, worktree, refuse)).toEqual(refuse(`${label} must be a real directory`))
    expect(existsSync(join(target, [...segments, name][index + 1] ?? 'runs.jsonl'))).toBe(false)
  })

  it('refuses a file where a folder of the chain goes', () => {
    writeFileSync(join(home, '.local'), '')
    expect(hostStateFolder(home, worktree, refuse)).toEqual(refuse('.local must be a real directory'))
  })

  it('builds the chain under the realpath of a home that is a link', () => {
    const link = join(root, 'link')
    symlinkSync(home, link)
    expect(hostStateFolder(link, worktree, refuse)).toBe(join(home, '.local/state/agent-flow/worktrees', name))
  })

  it('refuses a home that does not resolve', () => {
    expect(hostStateFolder(join(root, 'missing'), worktree, refuse)).toEqual(refuse('home cannot be resolved'))
  })

  it('refuses a relative home, even one that resolves', () => {
    expect(hostStateFolder('.', worktree, refuse)).toEqual(refuse('home must be an absolute path'))
  })
})

describe('existingHostStateFolder', () => {
  it('returns the folder when the whole chain is there', () => {
    hostStateFolder(home, worktree, refuse)
    expect(existingHostStateFolder(home, worktree, refuse)).toBe(join(home, '.local/state/agent-flow/worktrees', name))
  })

  it.each([0, 4])('returns undefined and creates nothing when folder %i of the chain is missing', (index) => {
    const folders = chain()
    if (index > 0) mkdirSync(folders[index - 1]!, { recursive: true })
    expect(existingHostStateFolder(home, worktree, refuse)).toBeUndefined()
    expect(existsSync(folders[index]!)).toBe(false)
  })

  it('refuses a link in the chain as the creating reader does', () => {
    const target = join(root, 'target')
    mkdirSync(target)
    symlinkSync(target, join(home, '.local'))
    expect(existingHostStateFolder(home, worktree, refuse)).toEqual(refuse('.local must be a real directory'))
  })

  it('refuses a relative home', () => {
    expect(existingHostStateFolder('.', worktree, refuse)).toEqual(refuse('home must be an absolute path'))
  })
})

describe('isMissing', () => {
  it('is true when the refusal says a file or folder is missing', () => {
    expect(isMissing(refuse('.local is missing'))).toBe(true)
    expect(isMissing(refuse('is missing'))).toBe(true)
  })

  it('is false for another refusal', () => {
    expect(isMissing(refuse('.local must be a real directory'))).toBe(false)
  })
})
