import { describe, expect, it } from 'vitest'
import { AgentsCard } from './agents-card'
import { renderElement } from './testing/render-element'
import type { RenderedElement } from './testing/render-element'

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const render = (agents: Parameters<typeof AgentsCard>[0]['agents']): Promise<RenderedElement> =>
  renderElement(<AgentsCard agents={agents} />)

const textsOf = (renderer: RenderedElement): string[] =>
  renderer.findAll((node) => (node.type as string) === 'Text').map((node) => node.children.join(''))

describe('AgentsCard', () => {
  it('shows_no_card_without_agents', async () => {
    expect((await render(undefined)).json()).toBeNull()
  })

  it('shows_each_row_label_then_state_with_hostile_text_stripped', async () => {
    const renderer = await render([
      { role: 'dev-a', label: 'Dev A', state: 'Running' },
      { role: 'x', label: 'x\u202e', state: 'Not started · starts after Implement' },
    ])
    expect(textsOf(renderer)).toEqual(['Agents', 'Dev A', 'Running', 'x', 'Not started · starts after Implement'])
  })

  it('shows_the_model_after_the_state_with_hostile_text_stripped', async () => {
    const renderer = await render([{ role: 'dev-a', label: 'Dev A', state: 'Running', model: 'opus\u202e' }])
    expect(textsOf(renderer)).toEqual(['Agents', 'Dev A', 'Running', 'opus'])
  })

  it('shows_the_loop_text_last_on_a_row_that_carries_one', async () => {
    const renderer = await render([
      { role: 'dev-a', label: 'Dev A', state: 'Running', model: 'opus', loop: 'Looping' },
      { role: 'qa', label: 'QA', state: 'Done' },
    ])
    expect(textsOf(renderer)).toEqual(['Agents', 'Dev A', 'Running', 'opus', 'Looping', 'QA', 'Done'])
  })
})
