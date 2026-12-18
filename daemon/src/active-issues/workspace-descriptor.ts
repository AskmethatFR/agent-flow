import { worktreeRootOf } from '../snapshot/worktree-root'

export type ActiveIssueDescriptor = {
  readonly id: string
  readonly projectId: string
  readonly status: string
  readonly project?: {
    readonly checkout: { readonly worktreeRoot?: string | null }
  } | null
}

export type WorkspaceDescriptor = {
  readonly workspaceId: string
  readonly projectId: string
  readonly status: string
  readonly worktreeRoot: string
}

export const workspaceDescriptorOf = (descriptor: ActiveIssueDescriptor): WorkspaceDescriptor | null => {
  const worktreeRoot = worktreeRootOf(descriptor)
  if (worktreeRoot === null) return null
  return {
    workspaceId: descriptor.id,
    projectId: descriptor.projectId,
    status: descriptor.status,
    worktreeRoot,
  }
}
