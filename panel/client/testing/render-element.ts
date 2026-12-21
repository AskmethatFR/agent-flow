import { act } from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'test-renderer'
import type { JsonElement, Root, TestInstance } from 'test-renderer'

export type { JsonElement, TestInstance } from 'test-renderer'

export type RenderedElement = {
  json(): JsonElement | null
  findAll(predicate: (node: TestInstance) => boolean): TestInstance[]
  find(predicate: (node: TestInstance) => boolean): TestInstance
  update(element: ReactElement): void
  unmount(): void
}

export const renderElement = async (element: ReactElement): Promise<RenderedElement> => {
  let root!: Root
  await act(async () => {
    root = createRoot()
    root.render(element)
  })
  const findAll = (predicate: (node: TestInstance) => boolean): TestInstance[] => root.container.queryAll(predicate)
  return {
    json: () => {
      const first = root.container.children[0]
      return first === undefined || typeof first === 'string' ? null : first.toJSON()
    },
    findAll,
    find: (predicate) => {
      const matches = findAll(predicate)
      const match = matches[0]
      if (matches.length !== 1 || match === undefined) throw new Error(`expected one matching element, found ${matches.length}`)
      return match
    },
    update: (nextElement) => root.render(nextElement),
    unmount: () => root.unmount(),
  }
}
