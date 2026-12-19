import { describe, expect, it } from 'vitest'
import { attentionLabelOf } from './attention-label'

describe('attentionLabelOf', () => {
  it.each([
    ['waiting_on_you', 'Waiting on you'],
    ['looping', 'Looping'],
    ['progressing', 'Progressing'],
    ['unknown', 'Unknown'],
  ] as const)('maps %s to %s', (attention, label) => {
    expect(attentionLabelOf(attention)).toBe(label)
  })
})
