import { describe, expect, it } from 'vitest'
import { buildSnapshot } from './index'

const now = new Date('2026-10-22T10:38:00Z')

const step = (id: string, role: string, status = 'todo', title = `Step ${id}`): Record<string, unknown> => ({
  id,
  title,
  role,
  status,
  origin: 'planned',
  startedAt: status === 'todo' ? null : '2026-10-22T10:00:00Z',
  endedAt: status === 'done' ? '2026-10-22T10:10:00Z' : null,
})

const planText = (...steps: Record<string, unknown>[]): string =>
  JSON.stringify({ issue: '#371', title: 'Agents card', steps })

const agentsOf = (text: string, status?: string) => buildSnapshot({ plan: text }, now, status).agents

describe('agents of the snapshot', () => {
  it('lists_one_row_per_role_in_order_of_first_appearance', () => {
    const text = planText(
      step('s1', 'dev-a'),
      step('s2', 'dev-b'),
      step('s3', 'dev-a'),
      step('s4', 'qa'),
      step('s5', 'security'),
      step('s6', 'qa'),
    )
    expect(agentsOf(text)?.map(({ role }) => role)).toEqual(['dev-a', 'dev-b', 'qa', 'security'])
  })

  it('labels_dev_letter_qa_security_pm_architect_and_keeps_an_unknown_role_as_written', () => {
    const roles = ['dev-a', 'dev-b', 'dev-c', 'qa', 'security', 'pm', 'architect', 'reviewer', 'dev-', 'dev-ab']
    const text = planText(...roles.map((role, index) => step(`s${index}`, role)))
    expect(agentsOf(text)?.map(({ label }) => label)).toEqual([
      'Dev A',
      'Dev B',
      'Dev C',
      'QA',
      'Security',
      'PM',
      'Architect',
      'reviewer',
      'dev-',
      'dev-ab',
    ])
  })

  const stateOf = (text: string, role: string, status?: string): string | undefined =>
    agentsOf(text, status)?.find((row) => row.role === role)?.state

  it('shows_not_started_with_the_title_of_the_step_before_its_first_step', () => {
    const text = planText(
      step('s1', 'dev-a', 'done', 'Write tests'),
      step('s2', 'dev-b', 'todo', 'Implement'),
      step('s3', 'qa'),
      step('s4', 'qa'),
    )
    expect(stateOf(text, 'qa')).toBe('Not started · starts after Implement')
  })

  it('shows_not_started_with_no_title_when_its_first_step_opens_the_plan', () => {
    const text = planText(step('s1', 'pm', 'todo', 'Frame'), step('s2', 'dev-a', 'todo', 'Implement'))
    expect(stateOf(text, 'pm')).toBe('Not started')
  })

  it('shows_done_when_every_step_of_the_role_is_done', () => {
    const text = planText(
      step('s1', 'dev-a', 'done', 'Implement'),
      step('s2', 'qa', 'done'),
      step('s3', 'dev-a', 'todo'),
      step('s4', 'qa', 'done'),
    )
    expect(stateOf(text, 'qa')).toBe('Done')
  })

  it('shows_waiting_when_the_role_has_done_and_todo_steps', () => {
    const text = planText(
      step('s1', 'dev-a', 'done', 'Implement'),
      step('s2', 'qa', 'done'),
      step('s3', 'dev-a', 'todo'),
      step('s4', 'qa', 'todo'),
    )
    expect(stateOf(text, 'qa')).toBe('Waiting')
  })

  it.each([
    ['missing', { unavailable: 'missing' } as const],
    ['unreadable', { unavailable: 'unreadable' } as const],
    ['not JSON', '{'],
  ])('carries_no_agents_when_the_plan_is_not_readable: %s', (_, plan) => {
    expect(buildSnapshot({ plan }, now, 'running')).not.toHaveProperty('agents')
  })

  const livePlan = planText(
    step('s1', 'dev-a', 'in_progress', 'Implement'),
    step('s2', 'dev-b', 'todo'),
    step('s3', 'qa', 'todo'),
    step('s4', 'security', 'todo'),
  )

  it('shows_running_on_the_current_steps_role_when_the_host_reports_it_running', () => {
    expect(stateOf(livePlan, 'dev-a', 'running')).toBe('Running')
  })

  it.each([
    ['idle', 'Stopped'],
    ['closed', 'Stopped'],
    ['paused', 'Unknown'],
  ])('shows_stopped_or_unknown_on_the_current_steps_role_as_the_host_reports: %s', (status, text) => {
    expect(stateOf(livePlan, 'dev-a', status)).toBe(text)
  })

  // dev-b's step started earlier: dev-a's, started last, is the current one.
  const twoLivePlan = planText(
    { ...step('s1', 'dev-b', 'in_progress', 'Write tests'), startedAt: '2026-10-22T09:00:00Z' },
    step('s2', 'dev-a', 'in_progress', 'Implement'),
    step('s3', 'qa', 'done'),
    step('s4', 'security', 'todo'),
  )

  it('shows_running_on_no_other_role', () => {
    const running = agentsOf(twoLivePlan, 'running')?.filter(({ state }) => state === 'Running')
    expect(running?.map(({ role }) => role)).toEqual(['dev-a'])
  })

  it.each([
    ['a role in progress that is not current', twoLivePlan, 'running', 'dev-b'],
    ['the current role when no host state is given', livePlan, undefined, 'dev-a'],
  ])('shows_unknown_for_a_role_in_progress_without_host_state: %s', (_, text, status, role) => {
    expect(stateOf(text, role, status)).toBe('Unknown')
  })

  const decision = (step: string, role: string, model?: string): string =>
    JSON.stringify({
      at: '2026-10-22T10:05:00Z',
      step,
      role,
      ...(model === undefined ? {} : { model }),
      kind: 'decision',
      title: 'Pick the parser',
      why: 'It reads the file once',
      confidence: 'high',
    })

  const modelPlan = planText(step('s1', 'dev-a', 'done'), step('s2', 'qa'), step('s3', 'dev-a'))

  const modelOf = (decisions: readonly string[], role: string): string | undefined =>
    buildSnapshot({ plan: modelPlan, decisions: `${decisions.join('\n')}\n` }, now).agents?.find((row) => row.role === role)
      ?.model

  it('shows_the_model_of_the_last_decision_of_the_role_declaring_one', () => {
    const decisions = [decision('s1', 'dev-a', 'sonnet'), decision('s2', 'qa', 'haiku'), decision('s3', 'dev-a', 'opus')]
    expect(modelOf(decisions, 'dev-a')).toBe('opus')
  })

  it('keeps_the_declared_model_when_a_later_decision_declares_none', () => {
    const decisions = [decision('s1', 'dev-a', 'sonnet'), decision('s3', 'dev-a')]
    expect(modelOf(decisions, 'dev-a')).toBe('sonnet')
  })

  it('shows_no_model_when_no_decision_of_the_role_declares_one', () => {
    const decisions = [decision('s1', 'dev-a', 'opus'), decision('s2', 'qa')]
    const row = buildSnapshot({ plan: modelPlan, decisions: `${decisions.join('\n')}\n` }, now).agents?.find(
      ({ role }) => role === 'qa',
    )
    expect(row).toEqual({ role: 'qa', label: 'QA', state: 'Not started · starts after Step s1' })
  })

  // Every field requests.schema.json requires; the instant carries milliseconds.
  const request = (id: string, role: string, step: string, blocking: boolean): string =>
    JSON.stringify({ id, at: '2026-10-22T10:30:00.000Z', step, role, type: 'question', text: 'Which table?', blocking })

  // Every field responses.schema.json requires.
  const response = (id: string): string => JSON.stringify({ id, at: '2026-10-22T10:35:00.000Z', answer: 'orders' })

  // No answer line means no responses file at all.
  const stateWith = (text: string, requests: readonly string[], responses: readonly string[], role: string): string | undefined =>
    buildSnapshot(
      {
        plan: text,
        requests: `${requests.join('\n')}\n`,
        ...(responses.length === 0 ? {} : { responses: `${responses.join('\n')}\n` }),
      },
      now,
      'running',
    ).agents?.find((row) => row.role === role)?.state

  it('pauses_a_role_with_an_unanswered_blocking_request', () => {
    expect(stateWith(livePlan, [request('r1', 'dev-b', 's2', true)], [], 'dev-b')).toBe('Paused on your question')
  })

  // dev-b holds the step in progress: the host reports its agent running.
  const devBLivePlan = planText(step('s1', 'dev-a', 'done', 'Implement'), step('s2', 'dev-b', 'in_progress', 'Review'), step('s3', 'qa'))

  it('pause_beats_the_running_host_state_of_the_current_role', () => {
    expect(stateWith(devBLivePlan, [request('r1', 'dev-b', 's2', true)], [], 'dev-b')).toBe('Paused on your question')
  })

  it.each([
    ['blocking and answered', request('r1', 'dev-b', 's2', true), [response('r1')]],
    ['not blocking', request('r1', 'dev-b', 's2', false), []],
  ])('keeps_running_when_the_request_is_answered_or_not_blocking: %s', (_, line, responses) => {
    expect(stateWith(devBLivePlan, [line], responses, 'dev-b')).toBe('Running')
  })

  // Every field verified-facts.schema.json requires; the instant carries milliseconds. A test that
  // fails three runs in a row with one fingerprint makes its step loop (drift/loop.ts).
  const failingRun = (step: string, role: string, at: string, test: string): { step: string; text: string } => ({
    step,
    text: JSON.stringify({
      at,
      tool: 'vitest',
      step,
      attachment: 'role',
      role,
      roleFrom: 'agent',
      passed: 0,
      total: 1,
      failedSuites: 0,
      failures: [{ test, fingerprint: '0'.repeat(32) }],
    }),
  })

  const runInstants = ['2026-10-22T10:10:00.000Z', '2026-10-22T10:20:00.000Z', '2026-10-22T10:30:00.000Z']

  // Three runs on the step: one test id fails them all, or each run fails another test.
  const runsOn = (step: string, role: string, looping: boolean) =>
    runInstants.map((at, index) => failingRun(step, role, at, looping ? 'a.test.ts > loops' : `a.test.ts > test ${index}`))

  const rowWith = (text: string, runs: readonly { step: string; text: string }[], status: string, role: string) =>
    buildSnapshot({ plan: text, verifiedFacts: { entries: runs, unattached: [], errors: [] } }, now, status).agents?.find(
      (row) => row.role === role,
    )

  it('shows_looping_on_a_running_role_whose_current_step_loops', () => {
    expect(rowWith(livePlan, runsOn('s1', 'dev-a', true), 'running', 'dev-a')).toMatchObject({ state: 'Running', loop: 'Looping' })
  })

  it('shows_no_loop_on_a_running_role_whose_current_step_does_not_loop', () => {
    expect(rowWith(livePlan, runsOn('s1', 'dev-a', false), 'running', 'dev-a')).toMatchObject({ state: 'Running', loop: 'No loop' })
  })

  // The loop text of each row in plan order: twoLivePlan lists dev-b, dev-a, qa, security.
  it.each([
    ['the current role is stopped while its step loops', livePlan, runsOn('s1', 'dev-a', true), 'idle', [undefined, undefined, undefined, undefined]],
    ['a step in progress that is not current loops', twoLivePlan, runsOn('s1', 'dev-b', true), 'running', [undefined, 'No loop', undefined, undefined]],
  ])('shows_no_loop_text_on_a_row_that_is_not_running: %s', (_, text, runs, status, loops) => {
    const agents = buildSnapshot({ plan: text, verifiedFacts: { entries: runs, unattached: [], errors: [] } }, now, status).agents
    expect(agents?.map(({ loop }) => loop)).toEqual(loops)
  })
})
