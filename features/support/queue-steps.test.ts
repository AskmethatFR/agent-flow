import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

vi.mock('@cucumber/cucumber', () => ({
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

import '../steps/queue-core.steps'
import '../steps/queue-rpc.steps'

describe('queue step definitions', () => {
  it('registers both queue deep-equal steps', () => {
    expect(registered).toContain('Then the queue lists {string} with its type, text, step, role, options and blocking')
    expect(registered).toContain('Then the snapshot queue lists {string} with its type, text, step, role, options and blocking')
  })
})
