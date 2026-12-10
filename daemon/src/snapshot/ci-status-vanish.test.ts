import { describe, expect, it, vi } from 'vitest'
import { resolveOnPath } from './ci-status'

// An executable that vanishes between the access check and the stat: statSync throws ENOENT after accessSync passed.
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  accessSync: () => undefined,
  statSync: () => {
    throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' })
  },
}))

describe('resolveOnPath, when an entry vanishes after its access check', () => {
  it('skips it and finds nothing, never throwing', () => {
    expect(resolveOnPath({ PATH: '/gone/bin' }, 'git')).toBeNull()
  })
})
