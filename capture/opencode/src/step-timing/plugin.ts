import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { captureStepTiming } from './step-timing'

type HostContext =
  | {
      readonly location?: { readonly directory?: unknown } | null
      readonly tool?: { readonly hook?: unknown } | null
    }
  | null
  | undefined

export type StepTimingPluginOptions = {
  readonly worktree: string | undefined
  readonly now: () => Date
}

const hostDirectory = (ctx: HostContext): string | undefined => {
  const directory = ctx?.location?.directory
  return typeof directory === 'string' && isAbsolute(directory) ? directory : undefined
}

export function createStepTimingPlugin({ worktree, now }: StepTimingPluginOptions) {
  return {
    id: 'agent-flow.step-timing',
    async setup(ctx: HostContext): Promise<(() => void) | undefined> {
      const tool = ctx?.tool
      const located = hostDirectory(ctx)
      const root = located ?? worktree
      if (root === undefined || root === '' || typeof tool?.hook !== 'function') return undefined
      let active = true
      tool.hook('execute.after', (event: unknown): void => {
        if (!active) return
        try {
          // The host loads this in every location and the writer creates a missing .agent-flow/.
          if (located !== undefined && !existsSync(join(located, '.agent-flow'))) return
          captureStepTiming(event, root, now)
        } catch {}
      })
      return () => {
        active = false
      }
    },
  }
}
