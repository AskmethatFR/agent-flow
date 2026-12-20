import type { LocalWorktreeDescriptor } from './worktrees'

export type LocalWorktreeSource = {
  current(): Promise<LocalWorktreeDescriptor | null | undefined>
  list(projectId: string): Promise<{ readonly entries: readonly LocalWorktreeDescriptor[] }>
}

export const createLocalWorktreeSource = (
  current: LocalWorktreeDescriptor,
  entries: readonly LocalWorktreeDescriptor[],
): LocalWorktreeSource => ({
  current: async () => current,
  list: async () => ({ entries }),
})
