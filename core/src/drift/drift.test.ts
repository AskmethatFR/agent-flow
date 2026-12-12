import { describe, expect, it } from 'vitest'
import type { PlanStep } from '../contracts/plan'
import { MAX_ERRORS } from '../contracts/contract-error'
import { digestOf } from './digest'
import { outOfScopeOf } from './out-of-scope'
import { MAX_SUBJECT_BYTES, driftIdOf, driftOf, isListedDriftId } from './drift'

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

  // The step lifecycle's rework of a done step: "<id>.rework-<n>", "<title> (rework <n>)", same role.
  const parentOf = (status: PlanStep['status']): PlanStep => ({ ...step('s1', 'planned', 'Add the parser'), status })

  // The lifecycle numbers a rework with at most 9 digits (step-lifecycle.ts reworkPattern).
  it.each([1, 10, 999_999_999])('lists no rework step, here rework %i of a done step of the plan', (number) => {
    const steps = [parentOf('done'), step(`s1.rework-${number}`, 'proposed', `Add the parser (rework ${number})`)]
    expect(driftOf(steps)).toEqual({ items: [], errors: [] })
  })

  it.each([
    ['no step of the plan is its parent', 's9.rework-1', 'Add the parser (rework 1)', 'dev-a', 'done'],
    ['its role differs from its parent', 's1.rework-1', 'Add the parser (rework 1)', 'architect', 'done'],
    ['its title names another rework', 's1.rework-1', 'Add the parser (rework 2)', 'dev-a', 'done'],
    ['its number is 0', 's1.rework-0', 'Add the parser (rework 0)', 'dev-a', 'done'],
    ['its number starts with 0', 's1.rework-01', 'Add the parser (rework 01)', 'dev-a', 'done'],
    ['its number has 10 digits', 's1.rework-1000000000', 'Add the parser (rework 1000000000)', 'dev-a', 'done'],
    ['its id goes on after the number', 's1.rework-1x', 'Add the parser (rework 1)', 'dev-a', 'done'],
    ['its id has no dot before rework', 's1-rework-1', 'Add the parser (rework 1)', 'dev-a', 'done'],
    ['its parent is todo', 's1.rework-1', 'Add the parser (rework 1)', 'dev-a', 'todo'],
    ['its parent is in progress', 's1.rework-1', 'Add the parser (rework 1)', 'dev-a', 'in_progress'],
  ] as const)('lists a proposed step that only looks like a rework: %s', (_, id, title, role, parentStatus) => {
    const steps = [parentOf(parentStatus), { ...step(id, 'proposed', title), role }]
    expect(driftOf(steps).items.map((item) => item.step)).toEqual([id])
  })

  // 5000 steps: 1250 done parents, each with its rework, a rework-looking step with no parent, and a plain proposal.
  it('lists only the plain proposals and the look-alikes of a 5000-step plan', () => {
    const steps = Array.from({ length: 1250 }, (_, index) => {
      const parent = { ...step(`p${index}`, 'planned', `Part ${index}`), status: 'done' as const }
      return [
        parent,
        step(`p${index}.rework-1`, 'proposed', `Part ${index} (rework 1)`),
        step(`q${index}.rework-1`, 'proposed', `Part ${index} (rework 1)`),
        step(`n${index}`, 'proposed'),
      ]
    }).flat()
    expect(steps).toHaveLength(5000)
    expect(driftOf(steps).items.map((item) => item.step)).toEqual(
      Array.from({ length: 1250 }, (_, index) => [`q${index}.rework-1`, `n${index}`]).flat(),
    )
  })

  it("lists no proposed step whose title is one of the host's standard step titles, matched exactly", () => {
    const steps = [step('8', 'proposed', 'Documentation capture'), step('9', 'proposed', 'documentation capture')]
    expect(driftOf(steps, new Set(['Documentation capture']))).toEqual({
      items: [addedStep('9', 'documentation capture')],
      errors: [],
    })
  })

  it('lists nothing for a plan with no proposed step', () => {
    expect(driftOf([step('s1', 'planned')])).toEqual({ items: [], errors: [] })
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

  // The answer record: the lines the daemon wrote when the panel answered a drift item (drift-approval S1-S3).
  const answerLine = (id: string, answer = 'Approve'): string => JSON.stringify({ id, at: '2026-12-10T10:00:00.000Z', answer })

  it('lists no item whose id the answer record holds, and lists the others', () => {
    const record = `${answerLine(`drift:added_step:${digestOf('s3')}`)}\n${answerLine('r-1')}\n`
    expect(driftOf([step('s3', 'proposed'), step('s4', 'proposed')], new Set(), record)).toEqual({
      items: [addedStep('s4')],
      errors: [],
    })
  })

  it('clears no item with a record line that fails the responses contract', () => {
    const id = `drift:added_step:${digestOf('s3')}`
    const record = `${answerLine(id, '')}\n${JSON.stringify({ id, answer: 'Approve' })}\n`
    expect(driftOf([step('s3', 'proposed')], new Set(), record)).toEqual({ items: [addedStep('s3')], errors: [] })
  })

  it.each([
    ['unreadable', 'cannot be read'],
    ['too-large', 'exceeds 1048576 characters'],
  ] as const)('lists every item and gives one error when the record is %s', (unavailable, message) => {
    expect(driftOf([step('s3', 'proposed')], new Set(), { unavailable })).toEqual({
      items: [addedStep('s3')],
      errors: [{ file: 'answer-record', location: null, field: null, message }],
    })
  })

  // An issue-level candidate (out-of-scope.ts): no step, so no step id and no role (Q8).
  const outOfScope = (path: string) => ({ kind: 'out_of_scope', subject: path, location: null, step: null, text: path })

  it('lists each issue-level candidate after the added_step items, with no step and no role', () => {
    expect(driftOf([step('s3', 'proposed')], new Set(), undefined, [outOfScope('daemon/src/main.ts')])).toEqual({
      items: [
        addedStep('s3'),
        {
          id: `drift:out_of_scope:${digestOf('daemon/src/main.ts')}`,
          step: null,
          role: '',
          type: 'out_of_scope',
          text: 'daemon/src/main.ts',
          options: ['Approve', 'Reject'],
          blocking: false,
          waitingTime: null,
          origin: 'detected',
        },
      ],
      errors: [],
    })
  })

  it('lists a candidate with its own options instead of Approve and Reject', () => {
    const tamper = { kind: 'scope_tamper', subject: 'scope.json x', location: null, step: null, text: 'scope.json', options: ['Acknowledge'] }
    const [item] = driftOf([], new Set(), undefined, [tamper]).items
    expect(item).toMatchObject({ id: `drift:scope_tamper:${digestOf('scope.json x')}`, type: 'scope_tamper', options: ['Acknowledge'] })
  })

  it('lists no issue-level item whose subject is past the cap, and gives one git-changes error naming no path', () => {
    const { items, errors } = driftOf([], new Set(), undefined, [outOfScope('a'.repeat(1025)), outOfScope('b.ts')])
    expect(items.map((item) => item.text)).toEqual(['b.ts'])
    expect(errors).toEqual([
      {
        file: 'git-changes',
        location: null,
        field: 'id',
        message: `exceeds ${MAX_SUBJECT_BYTES} bytes, so its drift item cannot be listed`,
      },
    ])
  })

  // Security F4: two paths that decode to the same text (invalid UTF-8 bytes read as U+FFFD) share one id; the
  // queue keys rows by id, so the id is listed once.
  it('lists an id once when two issue-level candidates share it', () => {
    const { items } = driftOf([], new Set(), undefined, [outOfScope('a\ufffdb'), outOfScope('c.ts'), outOfScope('a\ufffdb')])
    expect(items.map((item) => item.text)).toEqual(['a\ufffdb', 'c.ts'])
  })

  it(`keeps at most ${MAX_ERRORS} git-changes errors and one notice`, () => {
    const candidates = Array.from({ length: MAX_ERRORS + 2 }, (_, index) => outOfScope(`${index}`.padEnd(1025, 'a')))
    const { errors } = driftOf([], new Set(), undefined, candidates)
    expect(errors).toHaveLength(MAX_ERRORS + 1)
    expect(errors[MAX_ERRORS]).toMatchObject({ file: 'git-changes', message: `too many errors, only the first ${MAX_ERRORS} are shown` })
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

// The #219 security review: an answer may name only a drift item the worktree lists now.
describe('driftIdOf', () => {
  it('builds the id driftOf lists an item under', () => {
    expect(driftIdOf('widening', 'daemon/**')).toBe(`drift:widening:${digestOf('daemon/**')}`)
  })

  it.each([
    ['a lone surrogate', 'daemon/\uD800'],
    ['a subject one byte past the limit', 'a'.repeat(MAX_SUBJECT_BYTES + 1)],
  ])('gives no id to a subject with %s, which driftOf refuses', (_case, subject) => {
    expect(driftIdOf('widening', subject)).toBeNull()
  })
})

describe('isListedDriftId', () => {
  const planOf = (...steps: PlanStep[]): string => JSON.stringify({ issue: '#219', title: 'Drift approval', steps })
  const idOf = (stepId: string): string => `drift:added_step:${digestOf(stepId)}`
  const missing = { unavailable: 'missing' } as const

  it('holds the id of a proposed step of the plan', () => {
    expect(isListedDriftId(planOf(step('s2', 'planned'), step('s3', 'proposed')), missing, idOf('s3'), [])).toBe(true)
  })

  it.each([
    ['the step it digests is planned', planOf(step('s2', 'planned'), step('s3', 'proposed')), missing, idOf('s2')],
    ['no step of the plan has it', planOf(step('s3', 'proposed')), missing, idOf('s4')],
    ['the plan is missing', missing, missing, idOf('s3')],
    ['the plan is not a plan', '{"steps": []}', missing, idOf('s3')],
    ['its step has a standard title', planOf(step('s3', 'proposed', 'Review')), '{"titles": ["Review"]}', idOf('s3')],
  ] as const)('does not hold an id when %s', (_, plan, standardSteps, id) => {
    expect(isListedDriftId(plan, standardSteps, id, [])).toBe(false)
  })

  // out-of-scope S8: the tamper item of the worktree's scope.json can be acknowledged; the caller hands over what it lists.
  const tamper = { kind: 'scope_tamper', subject: 'scope.json x', location: null, step: null, text: 'scope.json', options: ['Acknowledge'] }
  const tamperId = `drift:scope_tamper:${digestOf('scope.json x')}`

  it('holds the id of a tamper item the caller lists', () => {
    expect(isListedDriftId(planOf(), missing, tamperId, [tamper])).toBe(true)
  })

  it('does not hold the id of a tamper item the caller does not list', () => {
    expect(isListedDriftId(planOf(), missing, tamperId, [])).toBe(false)
    expect(isListedDriftId(planOf(), missing, `drift:scope_tamper:${digestOf('scope.json y')}`, [tamper])).toBe(false)
  })

  // S13 (#228): an out_of_scope id is well-formed by shape alone — driftOf computed it from a path git listed,
  // so the answer does not re-read the listing for one.
  const outOfScopeId = (digest: string): string => `drift:out_of_scope:${digest}`

  it('does not hold an id that only ends like an out_of_scope id', () => {
    expect(isListedDriftId(missing, missing, `x${outOfScopeId('a'.repeat(32))}`, [])).toBe(false)
  })

  // S12 (#231): a lost_base id is held only while the caller lists it, never by its shape.
  const lostBase = { kind: 'lost_base', subject: 'base x', location: null, step: null, text: 'x', options: ['Acknowledge'] }

  it('holds the id of a lost_base item the caller lists, and no other well-formed lost_base id', () => {
    expect(isListedDriftId(planOf(), missing, `drift:lost_base:${digestOf('base x')}`, [lostBase])).toBe(true)
    expect(isListedDriftId(planOf(), missing, `drift:lost_base:${digestOf('base x')}`, [])).toBe(false)
    expect(isListedDriftId(planOf(), missing, `drift:lost_base:${digestOf('base y')}`, [lostBase])).toBe(false)
  })

  it('holds a well-formed out_of_scope id whether or not the plan lists it', () => {
    expect(isListedDriftId(missing, missing, outOfScopeId('a'.repeat(32)), [])).toBe(true)
  })

  // S13 (#228): the answer record is the only mechanism that clears an out_of_scope item, for either answer. The path
  // leaves the queue because driftOf already drops any listed id the record holds; the approval is not read back as a
  // scope entry, so nothing widens (out-of-scope/S6, S13).
  it.each([['Approve'], ['Reject']])(
    'clears the out_of_scope item of an answered path and keeps its sibling, whatever the answer (%s)',
    (answer) => {
      const approved = `drift:out_of_scope:${digestOf('daemon/src/main.ts')}`
      const record = `${JSON.stringify({ id: approved, at: '2026-12-10T10:00:00.000Z', answer })}\n`
      const drift = driftOf([], new Set(), record, outOfScopeOf(['daemon/src/main.ts', 'daemon/src/other.ts'], ['core/src/drift/**']))
      expect(drift.items.map(({ text }) => text)).toStrictEqual(['daemon/src/other.ts'])
    },
  )

  it('lists an out_of_scope path the record does not answer, and none of the paths that stay in scope', () => {
    const drift = driftOf([], new Set(), { unavailable: 'missing' }, outOfScopeOf(['daemon/src/main.ts', 'core/src/drift/a.ts'], ['core/src/drift/**']))
    expect(drift.items.map(({ text }) => text)).toStrictEqual(['daemon/src/main.ts'])
  })

  it.each([
    ['31 hex characters', 'a'.repeat(31)],
    ['33 hex characters', 'a'.repeat(33)],
    ['an uppercase hex character', 'A'.repeat(32)],
    ['a trailing byte', `${'a'.repeat(32)}b`],
    ['an empty digest', ''],
  ] as const)('does not hold an out_of_scope id with %s', (_, digest) => {
    expect(isListedDriftId(planOf(step('s3', 'proposed')), missing, outOfScopeId(digest), [])).toBe(false)
  })
})
