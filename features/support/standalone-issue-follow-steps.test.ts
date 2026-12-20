import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

vi.mock('@cucumber/cucumber', () => ({
  After: (pattern: unknown) => registered.push(`After ${String(pattern)}`),
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

import '../steps/standalone-issue-follow.steps'

describe('standalone-issue-follow step definitions', () => {
  it('registers the scenario Given, When, Then steps and cleanup', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(3)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(2)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(3)
    expect(registered.filter((entry) => entry.startsWith('After '))).toHaveLength(1)
  })
})
