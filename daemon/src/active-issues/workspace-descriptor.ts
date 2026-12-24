import { worktreeRootOf } from '../snapshot/worktree-root'

export type ActiveIssueDescriptor = {
  readonly id: string
  readonly name?: string | undefined
  readonly title?: string | null | undefined
  readonly projectId: string
  readonly status: string
  readonly project?: {
    readonly checkout: { readonly worktreeRoot?: string | null }
  } | null
}

export type WorkspaceDescriptor = {
  readonly workspaceId: string
  readonly name?: string | undefined
  readonly title?: string | null | undefined
  readonly projectId: string
  readonly status: string
  readonly worktreeRoot: string
}

export const workspaceDescriptorOf = (descriptor: ActiveIssueDescriptor): WorkspaceDescriptor | null => {
  const worktreeRoot = worktreeRootOf(descriptor)
  if (worktreeRoot === null) return null
  return {
    workspaceId: descriptor.id,
    name: descriptor.name,
    title: descriptor.title,
    projectId: descriptor.projectId,
    status: descriptor.status,
    worktreeRoot,
  }
}
