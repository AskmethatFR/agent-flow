import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { RunningAgentPicker } from './running-agent-picker'
import type { RunningAgentChoice, RunningAgentSelection } from './use-running-agent-selection'
import { renderElement } from './testing/render-element'
import type { JsonElement, RenderedElement, TestInstance } from './testing/render-element'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const choice = (workspaceId: string): RunningAgentChoice => ({
  workspaceId,
  label: `Running agent · ${workspaceId}`,
  state: 'running',
})

const textsOf = (node: JsonElement | JsonElement[] | null): string[] => {
  if (node === null) return []
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child))
  const children = node.children ?? []
  if (node.type === 'Text') return [children.map((child) => (typeof child === 'string' ? child : '')).join('')]
  return children.flatMap((child) => (typeof child === 'string' ? [] : textsOf(child)))
}

const styleOf = (
  node: JsonElement | JsonElement[] | null,
  content: string,
): { color?: string } | undefined => {
  if (node === null) return undefined
  if (Array.isArray(node)) {
    return node.map((child) => styleOf(child, content)).find((found) => found !== undefined)
  }
  const children = node.children ?? []
  if (node.type === 'Text' && children.join('') === content) return node.props.style as { color?: string }
  return children
    .map((child) => (typeof child === 'string' ? undefined : styleOf(child, content)))
    .find((found) => found !== undefined)
}

const pressablesOf = (renderer: RenderedElement): TestInstance[] =>
  renderer.findAll((child) => (child.type as string) === 'Pressable')

const renderPicker = async (props: {
  choices: readonly RunningAgentChoice[]
  selected: RunningAgentSelection | null
  onChoose?: (workspaceId: string) => void
}) => {
  const onChoose = props.onChoose ?? vi.fn()
  const renderer = await renderElement(
    <RunningAgentPicker
      choices={props.choices}
      selected={props.selected}
      onChoose={onChoose}
      textColor="#fff"
      accentColor="#08f"
    />,
  )
  return { renderer, onChoose }
}

describe('RunningAgentPicker', () => {
  it('renders nothing when no choice is offered and nothing is selected', async () => {
    const { renderer } = await renderPicker({ choices: [], selected: null })
    expect(renderer.json()).toBeNull()
    await act(async () => renderer.unmount())
  })

  it('lists every choice in order and reports the pressed workspace id', async () => {
    const { renderer, onChoose } = await renderPicker({ choices: [choice('w7'), choice('w8')], selected: null })
    expect(textsOf(renderer.json())).toEqual(['Running agents', 'Running agent · w7', 'Running agent · w8'])

    const pressables = pressablesOf(renderer)
    expect(pressables.map((node) => node.props.testID)).toEqual(['running-agent-w7', 'running-agent-w8'])
    const second = pressables[1]
    if (second === undefined) throw new Error('no second choice to press')
    await act(async () => {
      ;(second.props.onPress as () => void)()
    })
    expect(onChoose).toHaveBeenCalledWith('w8')
    await act(async () => renderer.unmount())
  })

  it('offers a touch target of at least 44 on each choice', async () => {
    const { renderer } = await renderPicker({ choices: [choice('w7')], selected: null })
    const [pressable] = pressablesOf(renderer)
    expect(pressable?.props.style).toMatchObject({ minHeight: 44 })
    await act(async () => renderer.unmount())
  })

  it('shows the selected agent with its state and keeps it out of the offered choices', async () => {
    const selected = choice('w7')
    const { renderer } = await renderPicker({ choices: [choice('w7'), choice('w8')], selected })

    expect(textsOf(renderer.json())).toEqual([
      'Running agents',
      'Selected agent',
      'Running agent · w7',
      'running',
      'Running agent · w8',
    ])
    expect(pressablesOf(renderer).map((node) => node.props.testID)).toEqual(['running-agent-w8'])
    await act(async () => renderer.unmount())
  })

  it('gives the heading a header role and every action a button role', async () => {
    const renderer = await renderElement(
      <RunningAgentPicker
        choices={[choice('w8')]}
        selected={choice('w7')}
        onChoose={vi.fn()}
        onOpen={vi.fn()}
        onClear={vi.fn()}
        textColor="#fff"
        accentColor="#08f"
      />,
    )
    const [heading] = renderer.findAll((node) => (node.type as string) === 'Text')

    expect(heading?.props.accessibilityRole).toBe('header')
    expect(heading?.props.style).toEqual({ color: '#fff', fontSize: 14, fontWeight: '600' })
    expect(pressablesOf(renderer).map((node) => node.props.accessibilityRole)).toEqual(['button', 'button', 'button'])
    await act(async () => renderer.unmount())
  })

  it('announces a refused choice even when nothing is left to show', async () => {
    const renderer = await renderElement(
      <RunningAgentPicker choices={[]} selected={null} refused onChoose={vi.fn()} textColor="#fff" accentColor="#08f" />,
    )

    expect(textsOf(renderer.json())).toEqual(['Running agents', 'That agent is no longer available'])
    const [, message] = renderer.findAll((node) => (node.type as string) === 'Text')
    expect(message?.props.accessibilityRole).toBe('alert')
    expect(message?.props.style).toEqual({ color: '#fff' })
    await act(async () => renderer.unmount())
  })

  it('keeps showing a selection when the choice list no longer offers it', async () => {
    const { renderer } = await renderPicker({ choices: [], selected: choice('w7') })
    expect(textsOf(renderer.json())).toEqual(['Running agents', 'Selected agent', 'Running agent · w7', 'running'])
    await act(async () => renderer.unmount())
  })

  it('draws the selection in the accent colour and the state and choices in the foreground colour', async () => {
    const { renderer } = await renderPicker({ choices: [choice('w7'), choice('w8')], selected: choice('w7') })
    const json = renderer.json()

    expect(styleOf(json, 'Selected agent')?.color).toBe('#08f')
    expect(styleOf(json, 'Running agent · w7')).toEqual({ color: '#08f' })
    expect(styleOf(json, 'running')?.color).toBe('#fff')
    expect(styleOf(json, 'Running agent · w8')).toEqual({ color: '#fff' })
    await act(async () => renderer.unmount())
  })

  it('strips control characters and bounds hostile labels of choices and of the selection', async () => {
    const hostile = `\u202e${'x'.repeat(300)}\u0007`
    const { renderer } = await renderPicker({
      choices: [{ workspaceId: 'w7', label: hostile, state: 'running' }],
      selected: { workspaceId: 'w8', label: hostile, state: 'running' },
    })

    const texts = textsOf(renderer.json())
    expect(texts).toContain(`${'x'.repeat(199)}…`)
    expect(texts.filter((text) => text === `${'x'.repeat(199)}…`)).toHaveLength(2)
    expect(texts.join(' ')).not.toContain('\u202e')
    expect(texts.join(' ')).not.toContain('\u0007')
    await act(async () => renderer.unmount())
  })
})
