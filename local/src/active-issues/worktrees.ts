import { isAbsolute } from 'node:path'

export type LocalWorktreeDescriptor = {
  readonly id: string
  readonly projectId: string
  readonly status: string
  readonly worktreeRoot?: string | null
  readonly path?: string | null
  readonly repositoryUrl?: string | null
}

export type LocalWorktree = {
  readonly workspaceId: string
  readonly projectId: string
  readonly status: string
  readonly worktreeRoot: string
}

export const localWorktreeOf = (descriptor: LocalWorktreeDescriptor): LocalWorktree | null => {
  const worktreeRoot = descriptor.worktreeRoot
  if (typeof worktreeRoot !== 'string' || !isAbsolute(worktreeRoot)) return null
  return {
    workspaceId: descriptor.id,
    projectId: descriptor.projectId,
    status: descriptor.status,
    worktreeRoot,
  }
}
