import { describe, expect, it } from 'vitest'
import { MAX_TEXT_LENGTH } from '../contracts'
import { factStepOf } from './index'

const step = (id: string, role: string, status = 'todo', startedAt: string | null = null) => ({
  id,
  title: 'Implementation',
  role,
  status,
  origin: 'planned',
  startedAt,
  endedAt: null,
})

const running = (id: string, role: string, startedAt: string) => step(id, role, 'in_progress', startedAt)

const planText = (...steps: Record<string, unknown>[]): string =>
  JSON.stringify({ issue: '#129', title: 'Fact step', steps })

const early = '2026-01-01T10:00:00.000Z'
const late = '2026-01-01T10:05:00.000Z'
const latest = '2026-01-01T10:10:00.000Z'

const unattached = { accepted: true, stepId: null, attachment: 'unattached' }

describe('factStepOf', () => {
  it('attaches the latest started step of the role, not the latest step overall', () => {
    const plan = planText(running('s1', 'qa', early), running('s2', 'dev-a', latest), running('s3', 'qa', late))
    expect(factStepOf(plan, 'qa')).toEqual({ accepted: true, stepId: 's3', attachment: 'role' })
  })

  it.each<[string, unknown]>([
    ['a named role', 'qa'],
    ['a null role', null],
  ])('attaches the only step in progress for %s', (_name, role) => {
    expect(factStepOf(planText(running('s1', 'dev-a', early)), role)).toEqual({
      accepted: true,
      stepId: 's1',
      attachment: 'only-step',
    })
  })

  it.each<[string, unknown]>([
    ['a named role with no step of its own', 'qa'],
    ['a null role', null],
  ])('leaves a fact unattached for %s when several steps are in progress', (_name, role) => {
    const plan = planText(running('s1', 'dev-a', early), running('s2', 'dev-b', late))
    expect(factStepOf(plan, role)).toEqual(unattached)
  })

  it.each<[string, unknown]>([
    ['a named role', 'qa'],
    ['a null role', null],
  ])('still refuses %s when no step is in progress', (_name, role) => {
    expect(factStepOf(planText(step('s1', 'dev-a')), role)).toEqual({
      accepted: false,
      errors: [{ file: 'decisions.jsonl', location: null, field: 'step', message: 'no step is in progress' }],
    })
  })

  it.each<[string, string]>([
    ['invalid', '{"issue":'],
    ['over the size cap', ' '.repeat(MAX_TEXT_LENGTH + 1)],
  ])('keeps refusing an %s plan', (_name, plan) => {
    expect(factStepOf(plan, 'qa')).toMatchObject({ accepted: false, errors: [{ file: 'plan.json' }] })
  })
})
