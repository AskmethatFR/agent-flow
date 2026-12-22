import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

vi.mock('@cucumber/cucumber', () => ({
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
}))

vi.mock('../support/panel-host.ts', () => ({
  stepOf: () => ({}),
  writePlan: () => {},
  writeRequests: () => {},
}))

import '../steps/panel-verdict-readable.steps'

describe('panel-verdict readable step definitions', () => {
  it('registers_the_panel_verdict_readable_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(3)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(4)
  })
})
