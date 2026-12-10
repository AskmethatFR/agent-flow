import { describe, expect, it } from 'vitest'
import type { PlanStep } from '../contracts/plan'
import { MAX_ERRORS } from '../contracts/contract-error'
import { digestOf } from './digest'
import { MAX_SUBJECT_BYTES, driftOf } from './drift'

const step = (id: string, origin: PlanStep['origin'], title = `Title of ${id}`): PlanStep => ({
  id,
  title,
  role: 'dev-a',
  status: 'todo',
  origin,
  startedAt: null,
  endedAt: null,
})

const addedStep = (id: string, title = `Title of ${id}`) => ({
  id: `drift:added_step:${digestOf(id)}`,
  step: id,
  role: 'dev-a',
  type: 'added_step',
  text: title,
  options: ['Approve', 'Reject'],
  blocking: false,
  waitingTime: null,
  origin: 'detected',
})

const tooLong = (location: number) => ({
  file: 'plan.json',
  location: `steps[${location}]`,
  field: 'id',
  message: `exceeds ${MAX_SUBJECT_BYTES} bytes, so its drift item cannot be listed`,
})

describe('driftOf', () => {
  it('lists each proposed step as an added_step item, in plan order, and no planned step', () => {
    const steps = [step('s1', 'planned'), step('s3', 'proposed', 'Refactor the logger'), step('s2', 'planned'), step('s4', 'proposed')]
    expect(driftOf(steps)).toEqual({ items: [addedStep('s3', 'Refactor the logger'), addedStep('s4')], errors: [] })
  })

  it('lists nothing for a plan with no proposed step', () => {
    expect(driftOf([step('s1', 'planned')])).toEqual({ items: [], errors: [] })
  })

  it('caps the subject at 1024 bytes', () => {
    expect(MAX_SUBJECT_BYTES).toBe(1024)
  })

  it.each([
    ['1024 one-byte characters', 'a'.repeat(1024)],
    ['512 two-byte characters', 'é'.repeat(512)],
  ])('lists a step whose id is %s, at the cap', (_, id) => {
    expect(driftOf([step(id, 'proposed')])).toEqual({ items: [addedStep(id)], errors: [] })
  })

  // Bytes, not UTF-16 units: 513 "é" are 513 units but 1026 bytes.
  it.each([
    ['1025 one-byte characters', 'a'.repeat(1025)],
    ['513 two-byte characters', 'é'.repeat(513)],
  ])('lists no item for a step whose id is %s, one past the cap, and gives one error at its index', (_, id) => {
    expect(driftOf([step('s3', 'proposed'), step(id, 'proposed'), step('s4', 'proposed')])).toEqual({
      items: [addedStep('s3'), addedStep('s4')],
      errors: [tooLong(1)],
    })
  })

  // A lone surrogate encodes as U+FFFD, so two different ids would share one digest.
  it.each([
    ['a lone high surrogate', 'x\ud800'],
    ['a lone low surrogate', 'x\udc00'],
  ])('lists no item for a step whose id holds %s, and gives one error at its index', (_, id) => {
    expect(driftOf([step('s3', 'proposed'), step(id, 'proposed')])).toEqual({
      items: [addedStep('s3')],
      errors: [
        {
          file: 'plan.json',
          location: 'steps[1]',
          field: 'id',
          message: 'is not well-formed Unicode, so its drift item cannot be listed',
        },
      ],
    })
  })

  it('lists a step whose id holds a surrogate pair', () => {
    expect(driftOf([step('x😀', 'proposed')])).toEqual({ items: [addedStep('x😀')], errors: [] })
  })

  it('gives no error for a planned step whose id is past the cap', () => {
    expect(driftOf([step('a'.repeat(1025), 'planned')])).toEqual({ items: [], errors: [] })
  })

  it(`keeps at most ${MAX_ERRORS} errors and one notice`, () => {
    const steps = Array.from({ length: MAX_ERRORS + 2 }, (_, index) => step(`${index}`.padEnd(1025, 'a'), 'proposed'))
    const { errors } = driftOf(steps)
    expect(errors).toHaveLength(MAX_ERRORS + 1)
    expect(errors[MAX_ERRORS - 1]).toEqual(tooLong(MAX_ERRORS - 1))
    expect(errors[MAX_ERRORS]).toEqual({
      file: 'plan.json',
      location: null,
      field: null,
      message: `too many errors, only the first ${MAX_ERRORS} are shown`,
    })
  })
})
