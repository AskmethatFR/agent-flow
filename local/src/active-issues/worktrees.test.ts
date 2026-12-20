import { describe, expect, it } from 'vitest'
import { localWorktreeOf } from './worktrees'

const descriptor = {
  id: 'w-42',
  projectId: 'project-current',
  status: 'running',
  worktreeRoot: '/worktrees/42',
  path: '/sentinel/path-7f3a',
  repositoryUrl: 'https://git.example.test/sentinel-repository-5e8f.git',
}

describe('localWorktreeOf', () => {
  it('projects a descriptor to its safe fields and drops host locations', () => {
    const projected = localWorktreeOf(descriptor)

    expect(projected).toEqual({
      workspaceId: 'w-42',
      projectId: 'project-current',
      status: 'running',
      worktreeRoot: '/worktrees/42',
    })
    const serialized = JSON.stringify(projected)
    expect(serialized).not.toContain('/sentinel/path-7f3a')
    expect(serialized).not.toContain('sentinel-repository-5e8f.git')
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['relative', 'worktrees/42'],
    ['empty', ''],
  ])('omits a descriptor whose worktree root is %s', (_label, worktreeRoot) => {
    expect(localWorktreeOf({ ...descriptor, worktreeRoot })).toBeNull()
  })

  it('omits a descriptor whose worktree root is not a string', () => {
    expect(localWorktreeOf({ ...descriptor, worktreeRoot: 42 as unknown as string })).toBeNull()
  })
})
