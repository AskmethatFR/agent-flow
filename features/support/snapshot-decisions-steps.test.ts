import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

vi.mock('@cucumber/cucumber', () => ({
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

import '../steps/snapshot-decisions.steps'

describe('snapshot-decisions step definitions', () => {
  it('registers the scenario Given, When and Then steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(3)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(1)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(4)
  })
})
