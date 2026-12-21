import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRendererJSON } from 'react-test-renderer'
import { PluginClientStateProvider, PluginRpcProvider } from '@getpaseo/plugin/client/host'
import type { PluginClientStateSource } from '@getpaseo/plugin/client/host'
import type { PluginWorkspaceSnapshot } from '@getpaseo/plugin'
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { AgentFlowPanel } from '../agent-flow-panel'

type Invoke = (method: string, input: unknown) => Promise<unknown>
type Layout = PluginWorkspacePanelProps['layout']

const theme = {
  colors: {
    surface0: '#000',
    surface1: '#111',
    surface2: '#222',
    border: '#333',
    foreground: '#fff',
    foregroundMuted: '#aaa',
    accent: '#08f',
    accentForeground: '#fff',
    statusSuccess: '#0a0',
    statusWarning: '#fa0',
    statusDanger: '#f00',
  },
} as unknown as PluginWorkspacePanelProps['theme']

const panelProps = (workspaceId: string, compact: boolean): PluginWorkspacePanelProps => ({
  context: 'workspace',
  workspaceId,
  theme,
  host: { id: 'test-host', label: 'Test host' },
  layout: { compact, platform: 'web' } satisfies Layout,
})

export type WorkspaceSource = {
  readonly source: PluginClientStateSource
  readonly notify: () => void
}

const workspaceSnapshotOf = (id: string, version: number): PluginWorkspaceSnapshot => ({
  id,
  projectId: 'project-1',
  projectDisplayName: 'Project',
  projectRootPath: '/project',
  directory: `/project/${id}`,
  projectKind: 'git',
  kind: 'worktree',
  name: id,
  title: id,
  status: 'running',
  statusEnteredAt: version === 0 ? null : `2026-12-19T00:00:${String(version).padStart(2, '0')}.000Z`,
  archivingAt: null,
  diffStat: null,
})

export const workspaceSourceOf = (): WorkspaceSource => {
  let version = 0
  const snapshots = new Map<string, PluginWorkspaceSnapshot>()
  const listeners = new Set<() => void>()
  const snapshotOf = (id: string): PluginWorkspaceSnapshot => {
    const existing = snapshots.get(id)
    if (existing !== undefined) return existing
    const created = workspaceSnapshotOf(id, version)
    snapshots.set(id, created)
    return created
  }
  return {
    source: {
      subscribe: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      getWorkspace: snapshotOf,
      getAgent: () => null,
    },
    notify: () => {
      version += 1
      for (const id of [...snapshots.keys()]) snapshots.set(id, workspaceSnapshotOf(id, version))
      for (const listener of listeners) listener()
    },
  }
}

const textsOf = (node: ReactTestRendererJSON | ReactTestRendererJSON[] | null): string[] => {
  if (node === null) return []
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child))
  const children = node.children ?? []
  if (node.type === 'Text') return [children.map((child) => (typeof child === 'string' ? child : '')).join('')]
  return children.flatMap((child) => (typeof child === 'string' ? [] : textsOf(child)))
}

const findText = (node: ReactTestRendererJSON | ReactTestRendererJSON[] | null, content: string): ReactTestRendererJSON | undefined => {
  if (node === null) return undefined
  if (Array.isArray(node)) return node.map((child) => findText(child, content)).find((found) => found !== undefined)
  const children = node.children ?? []
  if (node.type === 'Text' && children.join('') === content) return node
  return children.map((child) => (typeof child === 'string' ? undefined : findText(child, content))).find((found) => found !== undefined)
}

export type RenderedPanel = {
  texts(): string[]
  styleOf(content: string): { color?: string } | undefined
  surface(): unknown
  rootPadding(): unknown
  press(content: string): Promise<void>
  // The style of the Pressable that holds the content: its hit area.
  pressableStyleOf(content: string): Record<string, unknown>
  // The props of the Pressable that holds the content: what it announces.
  pressablePropsOf(content: string): Record<string, unknown>
  // The props of the Text that shows the content.
  textPropsOf(content: string): Record<string, unknown>
  // Every host element, in render order, with what decides its layout direction and scroll axis.
  hostStyles(): { type: string; horizontal: unknown; style: Record<string, unknown> }[]
  changeText(testID: string, text: string): Promise<void>
  valueOf(testID: string): string
  pressId(testID: string): Promise<void>
  // Two presses in one act, both through the props of one render, as two taps in the same tick.
  pressIdTwice(testID: string): Promise<void>
  propsOf(testID: string): Record<string, unknown>
  // The texts inside the host element with this testID, in render order; none when no element has it.
  textsIn(testID: string): string[]
  // The texts of each host element with this testID, one list per element, in render order.
  textGroupsIn(testID: string): string[][]
  update(workspaceId: string): Promise<void>
  notifyWorkspaceChange(): Promise<void>
  unmount(): Promise<void>
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export const renderPanel = async (
  invoke: Invoke,
  options: { workspaceId?: string; compact?: boolean; workspace?: WorkspaceSource } = {},
): Promise<RenderedPanel> => {
  const compact = options.compact ?? false
  const workspace = options.workspace ?? workspaceSourceOf()
  const element = (workspaceId: string) => (
    <PluginClientStateProvider source={workspace.source}>
      <PluginRpcProvider invoke={invoke}>
        <AgentFlowPanel {...panelProps(workspaceId, compact)} />
      </PluginRpcProvider>
    </PluginClientStateProvider>
  )
  let renderer!: ReturnType<typeof create>
  await act(async () => {
    renderer = create(element(options.workspaceId ?? 'w1'))
  })
  const hostType = (node: ReactTestInstance) => node.type as string
  const pressableHolding = (content: string): ReactTestInstance => {
    const holdsContent = (node: ReactTestInstance) =>
      node.findAll((child) => hostType(child) === 'Text' && child.children.join('') === content).length > 0
    const pressable = renderer.root.findAll((node) => hostType(node) === 'Pressable' && holdsContent(node))[0]
    if (pressable === undefined) throw new Error(`no pressable holds "${content}"`)
    return pressable
  }
  return {
    texts: () => textsOf(renderer.toJSON() as ReactTestRendererJSON | ReactTestRendererJSON[] | null),
    styleOf: (content) =>
      findText(renderer.toJSON() as ReactTestRendererJSON | ReactTestRendererJSON[] | null, content)?.props.style as
        | { color?: string }
        | undefined,
    surface: () => ((renderer.toJSON() as ReactTestRendererJSON).props.style as { backgroundColor?: unknown }).backgroundColor,
    rootPadding: () => {
      const root = renderer.toJSON() as ReactTestRendererJSON
      const style = root.props.contentContainerStyle as { padding?: unknown } | undefined
      return style?.padding
    },
    press: async (content) => {
      const pressable = pressableHolding(content)
      await act(async () => {
        ;(pressable.props.onPress as () => void)()
      })
    },
    pressableStyleOf: (content) => (pressableHolding(content).props.style ?? {}) as Record<string, unknown>,
    pressablePropsOf: (content) => pressableHolding(content).props as Record<string, unknown>,
    textPropsOf: (content) =>
      findText(renderer.toJSON() as ReactTestRendererJSON | ReactTestRendererJSON[] | null, content)?.props ?? {},
    hostStyles: () =>
      renderer.root
        .findAll((node) => typeof node.type === 'string')
        .map((node) => ({
          type: hostType(node),
          horizontal: node.props.horizontal,
          style: { ...(node.props.style ?? {}), ...(node.props.contentContainerStyle ?? {}) },
        })),
    changeText: async (testID, text) => {
      const field = renderer.root.find((node) => (node.type as string) === 'TextInput' && node.props.testID === testID)
      await act(async () => {
        ;(field.props.onChangeText as (text: string) => void)(text)
      })
    },
    valueOf: (testID) =>
      renderer.root.find((node) => (node.type as string) === 'TextInput' && node.props.testID === testID).props.value as string,
    pressId: async (testID) => {
      const pressable = renderer.root.find((node) => (node.type as string) === 'Pressable' && node.props.testID === testID)
      await act(async () => {
        ;(pressable.props.onPress as () => void)()
      })
    },
    pressIdTwice: async (testID) => {
      const onPress = renderer.root.find((node) => (node.type as string) === 'Pressable' && node.props.testID === testID).props
        .onPress as () => void
      await act(async () => {
        onPress()
        onPress()
      })
    },
    propsOf: (testID) => renderer.root.find((node) => node.props.testID === testID && typeof node.type === 'string').props,
    textsIn: (testID) =>
      renderer.root
        .findAll((node) => node.props.testID === testID && typeof node.type === 'string')
        .flatMap((holder) => holder.findAll((node) => hostType(node) === 'Text'))
        .map((text) => text.children.join('')),
    textGroupsIn: (testID) =>
      renderer.root
        .findAll((node) => node.props.testID === testID && typeof node.type === 'string')
        .map((holder) => holder.findAll((node) => hostType(node) === 'Text').map((text) => text.children.join(''))),
    update: async (workspaceId) => {
      await act(async () => {
        renderer.update(element(workspaceId))
      })
    },
    notifyWorkspaceChange: async () => {
      await act(async () => {
        workspace.notify()
      })
    },
    unmount: async () => {
      await act(async () => {
        renderer.unmount()
      })
    },
  }
}
