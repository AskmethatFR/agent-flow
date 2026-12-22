import * as fs from 'node:fs'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ReadIo } from '@agent-flow/daemon/snapshot'
import type {
  FollowIssueReply,
  IssueFollowDetail,
  IssueFollowStep,
} from '../../local/src/issue-follow/follow-issue'
import type { ProofRecords } from './standalone-real-issue-proof.ts'
import {
  baselineOf,
  baselineVerdictOf,
  captureCheckpoint,
  doneVerdictOf,
  launchVerdictOf,
  refreshVerdictOf,
  runProofCommand,
  verifyCheckpoint,
} from './standalone-real-issue-proof.ts'

const now = new Date('2026-12-20T10:00:00.000Z')
const plan = {
  issue: '#322',
  title: 'Follow real issue',
  steps: [
    {
      id: 's1',
      title: 'Capture',
      role: 'dev-a',
      status: 'done',
      origin: 'planned',
      startedAt: '2026-12-20T09:00:00.000Z',
      endedAt: '2026-12-20T09:30:00.000Z',
    },
    {
      id: 's2',
      title: 'Follow',
      role: 'dev-a',
      status: 'in_progress',
      origin: 'planned',
      startedAt: '2026-12-20T09:30:00.000Z',
      endedAt: null,
    },
    {
      id: 's3',
      title: 'Verify',
      role: 'qa',
      status: 'todo',
      origin: 'planned',
      startedAt: null,
      endedAt: null,
    },
  ],
}
const loggedDecision = {
  title: 'Use existing records',
  why: 'The adapter must not duplicate capture',
  rejected: ['Write a second record'],
  role: 'dev-a',
  kind: 'decision' as const,
  confidence: 'high' as const,
}
const shownDecision = { ...loggedDecision, model: null, at: null }
const planText = JSON.stringify(plan)
const decisionsText = `${JSON.stringify({
  at: '2026-12-20T09:15:00.000Z',
  step: 's1',
  ...loggedDecision,
})}\n`
const ok = { ok: true, field: null, reason: null }
const roots: string[] = []
const donePlan = {
  issue: '#322',
  title: 'Follow real issue',
  steps: [
    {
      id: 's1',
      title: 'Capture',
      role: 'dev-a',
      status: 'done',
      origin: 'planned',
      startedAt: '2026-12-20T09:00:00.000Z',
      endedAt: '2026-12-20T09:30:00.000Z',
    },
    {
      id: 's2',
      title: 'Follow',
      role: 'dev-a',
      status: 'done',
      origin: 'planned',
      startedAt: '2026-12-20T09:30:00.000Z',
      endedAt: '2026-12-20T10:00:00.000Z',
    },
    {
      id: 's3',
      title: 'Verify',
      role: 'qa',
      status: 'done',
      origin: 'planned',
      startedAt: '2026-12-20T10:00:00.000Z',
      endedAt: '2026-12-20T10:15:00.000Z',
    },
  ],
}
const secondDecision = {
  ...loggedDecision,
  title: 'Keep records in the adapter',
  why: 'The adapter reads the run records as written',
}
const shownSecondDecision = { ...secondDecision, model: null, at: null }
const doneDecisionsText = `${decisionsText}${JSON.stringify({
  at: '2026-12-20T09:45:00.000Z',
  step: 's2',
  ...secondDecision,
})}\n`

const stepOf = (detail: IssueFollowDetail, index: number): IssueFollowStep =>
  detail.steps[index] as IssueFollowStep

const followReply = (): FollowIssueReply => ({
  kind: 'issue-follow',
  detail: {
    title: 'Follow real issue',
    steps: [
      {
        id: 's1',
        title: 'Capture',
        status: 'done',
        timeSpent: { label: '30 min', milliseconds: 1_800_000 },
        decisions: [shownDecision],
      },
      {
        id: 's2',
        title: 'Follow',
        status: 'in_progress',
        timeSpent: { label: '30 min', milliseconds: 1_800_000 },
        decisions: [],
      },
      { id: 's3', title: 'Verify', status: 'todo', timeSpent: null, decisions: [] },
    ],
    currentStepId: 's2',
    errors: [],
  },
})

const records = (): ProofRecords => ({ plan: planText, decisions: decisionsText, now })

const fixture = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-real-issue-proof-')))
  roots.push(root)
  const worktree = join(root, 'worktree')
  const agentFlow = join(worktree, '.agent-flow')
  const evidence = join(root, 'evidence')
  mkdirSync(agentFlow, { recursive: true })
  mkdirSync(evidence)
  const planPath = join(agentFlow, 'plan.json')
  writeFileSync(planPath, planText)
  writeFileSync(join(agentFlow, 'decisions.jsonl'), decisionsText)
  return { root, worktree, evidence, planPath }
}

const coreFixture = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-real-issue-core-')))
  roots.push(root)
  mkdirSync(join(root, 'core', 'src', 'snapshot'), { recursive: true })
  mkdirSync(join(root, 'core', 'schemas'), { recursive: true })
  mkdirSync(join(root, 'local', 'src'), { recursive: true })
  mkdirSync(join(root, 'docs'), { recursive: true })
  writeFileSync(join(root, 'core', 'src', 'index.ts'), 'export const core = 1\n')
  writeFileSync(join(root, 'core', 'src', 'snapshot', 'snapshot.ts'), 'export const snapshot = 1\n')
  writeFileSync(join(root, 'core', 'schemas', 'decisions.schema.json'), '{"$id":"urn:agent-flow:schema:decision:1"}\n')
  writeFileSync(join(root, 'core', 'schemas', 'plan.schema.json'), '{"$id":"urn:agent-flow:schema:plan:1"}\n')
  writeFileSync(join(root, 'local', 'src', 'proof.ts'), 'export const proof = 1\n')
  writeFileSync(join(root, 'docs', 'notes.md'), 'notes\n')
  return root
}

const captureOptions = (mode: 'launch' | 'refresh' | 'done', current: ReturnType<typeof fixture>) => ({
  mode,
  worktree: current.worktree,
  evidenceDir: current.evidence,
  now,
  io: fs,
  home: join(current.root, 'home'),
  env: {},
})

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('standalone real issue proof', () => {
  it('captured_launch_checkpoint_shows_title_ordered_steps_current_step_and_time', async () => {
    const current = fixture()

    const captured = await captureCheckpoint(captureOptions('launch', current))

    expect(captured).toEqual(ok)
    expect(verifyCheckpoint(current.evidence)).toEqual(ok)
    const reply = JSON.parse(readFileSync(join(current.evidence, 'reply.json'), 'utf8')) as FollowIssueReply
    expect(reply.kind).toBe('issue-follow')
    if (reply.kind !== 'issue-follow') return
    expect(reply.detail.title).toBe('Follow real issue')
    expect(reply.detail.steps.map(({ id }) => id)).toEqual(['s1', 's2', 's3'])
    expect(reply.detail.currentStepId).toBe('s2')
    expect(reply.detail.steps[1]?.timeSpent).toEqual({ label: '30 min', milliseconds: 1_800_000 })
    expect(readFileSync(join(current.evidence, 'plan.json'), 'utf8')).toBe(planText)
    expect(readFileSync(join(current.evidence, 'decisions.jsonl'), 'utf8')).toBe(decisionsText)
  })

  it('done_checkpoint_without_reselection_shows_every_step_done_final_time_and_every_decision', async () => {
    const current = fixture()
    expect(await captureCheckpoint(captureOptions('launch', current))).toEqual(ok)
    writeFileSync(current.planPath, JSON.stringify(donePlan))
    writeFileSync(join(current.worktree, '.agent-flow', 'decisions.jsonl'), doneDecisionsText)

    const done = await captureCheckpoint(captureOptions('done', current))

    expect(done).toEqual(ok)
    expect(JSON.parse(readFileSync(join(current.evidence, 'selection.json'), 'utf8')) as unknown).toEqual({
      title: 'Follow real issue',
      stepIds: ['s1', 's2', 's3'],
    })
    const reply = JSON.parse(readFileSync(join(current.evidence, 'reply.json'), 'utf8')) as FollowIssueReply
    expect(reply.kind).toBe('issue-follow')
    if (reply.kind !== 'issue-follow') return
    expect(reply.detail.steps.map(({ status }) => status)).toEqual(['done', 'done', 'done'])
    expect(reply.detail.steps.map(({ timeSpent }) => timeSpent)).toEqual([
      { label: '30 min', milliseconds: 1_800_000 },
      { label: '30 min', milliseconds: 1_800_000 },
      { label: '15 min', milliseconds: 900_000 },
    ])
    expect(reply.detail.steps.flatMap(({ decisions }) => decisions)).toEqual([shownDecision, shownSecondDecision])
    expect(reply.detail.currentStepId).toBeNull()
    expect(JSON.parse(readFileSync(join(current.evidence, 'verdict.json'), 'utf8')) as unknown).toEqual({
      mode: 'done',
      at: now.toISOString(),
      verdict: ok,
    })
    expect(verifyCheckpoint(current.evidence)).toEqual(ok)

    const unselected = fixture()
    writeFileSync(unselected.planPath, JSON.stringify(donePlan))
    writeFileSync(join(unselected.worktree, '.agent-flow', 'decisions.jsonl'), doneDecisionsText)
    expect(await captureCheckpoint(captureOptions('done', unselected))).toEqual({
      ok: false,
      field: 'selection.json',
      reason: 'unreadable',
    })
    expect(existsSync(join(unselected.evidence, 'reply.json'))).toBe(false)
  })

  it('done_verdict_fails_on_reselection_unfinished_step_missing_time_or_decision', () => {
    const doneReply = (): FollowIssueReply => ({
      kind: 'issue-follow',
      detail: {
        title: 'Follow real issue',
        steps: [
          {
            id: 's1',
            title: 'Capture',
            status: 'done',
            timeSpent: { label: '30 min', milliseconds: 1_800_000 },
            decisions: [shownDecision],
          },
          {
            id: 's2',
            title: 'Follow',
            status: 'done',
            timeSpent: { label: '30 min', milliseconds: 1_800_000 },
            decisions: [shownSecondDecision],
          },
          {
            id: 's3',
            title: 'Verify',
            status: 'done',
            timeSpent: { label: '15 min', milliseconds: 900_000 },
            decisions: [],
          },
        ],
        currentStepId: null,
        errors: [],
      },
    })
    const selection = { title: 'Follow real issue', stepIds: ['s1', 's2', 's3'] }
    const doneRecords = (): ProofRecords => ({ plan: JSON.stringify(donePlan), decisions: doneDecisionsText, now })

    const reselectedTitle = doneReply()
    if (reselectedTitle.kind === 'issue-follow') Reflect.set(reselectedTitle.detail, 'title', 'Another issue')
    const reselectedSteps = doneReply()
    if (reselectedSteps.kind === 'issue-follow') {
      Reflect.set(reselectedSteps.detail, 'steps', reselectedSteps.detail.steps.slice(0, 2))
    }
    const staleCurrentStep = doneReply()
    if (staleCurrentStep.kind === 'issue-follow') Reflect.set(staleCurrentStep.detail, 'currentStepId', 's3')
    const wrongTime = doneReply()
    if (wrongTime.kind === 'issue-follow') {
      Reflect.set(stepOf(wrongTime.detail, 2), 'timeSpent', { label: '1 min', milliseconds: 60_000 })
    }
    const missingDecision = doneReply()
    if (missingDecision.kind === 'issue-follow') Reflect.set(stepOf(missingDecision.detail, 0), 'decisions', [])

    for (const [field, reply] of [
      ['selection', reselectedTitle],
      ['selection', reselectedSteps],
      ['steps', staleCurrentStep],
      ['timeSpent', wrongTime],
      ['decisions', missingDecision],
    ] as const) {
      expect(doneVerdictOf(reply, doneRecords(), selection)).toMatchObject({ ok: false, field })
    }
    expect(doneVerdictOf(followReply(), records(), selection)).toMatchObject({ ok: false, field: 'steps' })

    const untimedPlan = {
      ...donePlan,
      steps: donePlan.steps.map((step) => (step.id === 's3' ? { ...step, endedAt: null } : step)),
    }
    const untimedReply = doneReply()
    if (untimedReply.kind === 'issue-follow') Reflect.set(stepOf(untimedReply.detail, 2), 'timeSpent', null)
    expect(
      doneVerdictOf(untimedReply, { ...doneRecords(), plan: JSON.stringify(untimedPlan) }, selection),
    ).toMatchObject({ ok: false, field: 'timeSpent' })

    expect(
      doneVerdictOf(doneReply(), { ...doneRecords(), decisions: { unavailable: 'missing' } }, selection),
    ).toEqual({ ok: false, field: 'decisions', reason: 'decisions-record-missing' })
    expect(doneVerdictOf({ kind: 'refused', reason: 'unknown-worktree' }, doneRecords(), selection)).toEqual({
      ok: false,
      field: 'reply',
      reason: 'refused',
    })
    expect(doneVerdictOf(doneReply(), doneRecords(), selection)).toEqual(ok)
  })

  it('unchanged_core_and_frozen_contracts_pass_the_proof', () => {
    const root = coreFixture()

    const recorded = baselineOf(root)

    expect(recorded.map(({ path }) => path)).toEqual([
      'core/schemas/decisions.schema.json',
      'core/schemas/plan.schema.json',
      'core/src/index.ts',
      'core/src/snapshot/snapshot.ts',
    ])
    expect(baselineVerdictOf(recorded, baselineOf(root))).toEqual(ok)
  })

  it('changed_added_or_removed_core_or_contract_file_fails_the_proof', () => {
    const root = coreFixture()
    const recorded = baselineOf(root)

    writeFileSync(join(root, 'core', 'src', 'index.ts'), 'export const core = 2\n')
    expect(baselineVerdictOf(recorded, baselineOf(root))).toEqual({
      ok: false,
      field: 'core/src/index.ts',
      reason: 'changed',
    })

    const added = coreFixture()
    const addedBaseline = baselineOf(added)
    writeFileSync(join(added, 'core', 'src', 'snapshot', 'drift.ts'), 'export const drift = 1\n')
    expect(baselineVerdictOf(addedBaseline, baselineOf(added))).toEqual({
      ok: false,
      field: 'core/src/snapshot/drift.ts',
      reason: 'added',
    })

    const removed = coreFixture()
    const removedBaseline = baselineOf(removed)
    rmSync(join(removed, 'core', 'schemas', 'plan.schema.json'))
    expect(baselineVerdictOf(removedBaseline, baselineOf(removed))).toEqual({
      ok: false,
      field: 'core/schemas/plan.schema.json',
      reason: 'removed',
    })

    const noCore = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-real-issue-empty-')))
    roots.push(noCore)
    expect(baselineOf(noCore)).toEqual([])
  })

  it('changes_outside_core_and_frozen_contracts_leave_the_baseline_equal', () => {
    const root = coreFixture()
    const recorded = baselineOf(root)

    writeFileSync(join(root, 'local', 'src', 'proof.ts'), 'export const proof = 2\n')
    writeFileSync(join(root, 'docs', 'notes.md'), 'changed notes\n')
    mkdirSync(join(root, 'core-other'))
    writeFileSync(join(root, 'core-other', 'index.ts'), 'export const other = 1\n')

    expect(baselineVerdictOf(recorded, baselineOf(root))).toEqual(ok)
  })

  it('proof_command_writes_baseline_and_verdict_and_exits_by_ok', async () => {
    const root = coreFixture()
    const evidence = join(root, 'evidence')
    let stdout = ''
    let stderr = ''

    const status = await runProofCommand(
      ['baseline', root, evidence, now.toISOString()],
      (text) => {
        stdout += text
      },
      (text) => {
        stderr += text
      },
      { io: fs, home: join(root, 'home'), env: {} },
    )

    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    expect(JSON.parse(stdout) as unknown).toEqual(ok)
    expect(JSON.parse(readFileSync(join(evidence, 'baseline.json'), 'utf8')) as unknown).toEqual(baselineOf(root))
    expect(JSON.parse(readFileSync(join(evidence, 'verdict.json'), 'utf8')) as unknown).toEqual({
      mode: 'baseline',
      at: now.toISOString(),
      verdict: ok,
    })
    expect(verifyCheckpoint(evidence)).toEqual(ok)

    const empty = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-real-issue-empty-')))
    roots.push(empty)
    const failingEvidence = join(empty, 'evidence')
    let failedOut = ''
    const failedStatus = await runProofCommand(['baseline', empty, failingEvidence, now.toISOString()], (text) => {
      failedOut += text
    }, () => {})

    expect(failedStatus).toBe(1)
    expect(JSON.parse(failedOut) as unknown).toEqual({ ok: false, field: 'core', reason: 'missing' })
    expect(verifyCheckpoint(failingEvidence)).toEqual({ ok: false, field: 'core', reason: 'missing' })
  })

  it('launch_verdict_fails_when_title_current_step_or_time_is_missing', () => {
    const missingTitle = followReply()
    const missingCurrentStep = followReply()
    const missingTime = followReply()
    const reorderedSteps = followReply()
    if (missingTitle.kind === 'issue-follow') Reflect.set(missingTitle.detail, 'title', null)
    if (missingCurrentStep.kind === 'issue-follow') Reflect.set(missingCurrentStep.detail, 'currentStepId', null)
    if (missingTime.kind === 'issue-follow') Reflect.set(stepOf(missingTime.detail, 1), 'timeSpent', null)
    if (reorderedSteps.kind === 'issue-follow') {
      Reflect.set(reorderedSteps.detail, 'steps', [...reorderedSteps.detail.steps].reverse())
    }

    for (const [field, reply] of [
      ['title', missingTitle],
      ['steps', reorderedSteps],
      ['currentStep', missingCurrentStep],
      ['timeSpent', missingTime],
    ] as const) {
      expect(launchVerdictOf(reply, records())).toMatchObject({ ok: false, field })
    }
    expect(launchVerdictOf(followReply(), records())).toEqual(ok)
  })

  it('capture_refuses_when_records_move_or_cannot_be_read', async () => {
    const unreadable = fixture()
    rmSync(unreadable.planPath)
    writeFileSync(join(unreadable.root, 'outside.json'), planText)
    symlinkSync(join(unreadable.root, 'outside.json'), unreadable.planPath)

    const refused = await captureCheckpoint(captureOptions('launch', unreadable))

    expect(refused).toEqual({ ok: false, field: 'plan.json', reason: 'unreadable' })
    expect(existsSync(join(unreadable.evidence, 'reply.json'))).toBe(false)

    const moving = fixture()
    let moved = false
    const readSync = ((fd: number, buffer: Buffer, offset: number, length: number, position: number | null) => {
      const count = fs.readSync(fd, buffer, offset, length, position)
      if (!moved) {
        moved = true
        renameSync(moving.planPath, `${moving.planPath}.moved`)
      }
      return count
    }) as ReadIo['readSync']
    const movingIo: ReadIo = { ...fs, readSync }

    const movedResult = await captureCheckpoint({ ...captureOptions('launch', moving), io: movingIo })

    expect(movedResult).toEqual({ ok: false, field: 'plan.json', reason: 'changed-during-capture' })
    expect(existsSync(join(moving.evidence, 'reply.json'))).toBe(false)
  })

  it('refresh_reply_matches_records_captured_beside_it_for_the_five_fields', async () => {
    const current = fixture()
    let stdout = ''
    let stderr = ''

    const status = await runProofCommand(
      ['refresh', current.worktree, current.evidence, now.toISOString()],
      (text) => {
        stdout += text
      },
      (text) => {
        stderr += text
      },
      { io: fs, home: join(current.root, 'home'), env: {} },
    )

    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    expect(JSON.parse(stdout) as unknown).toEqual(ok)
    expect(verifyCheckpoint(current.evidence)).toEqual(ok)
    const reply = JSON.parse(readFileSync(join(current.evidence, 'reply.json'), 'utf8')) as FollowIssueReply
    expect(reply).toEqual(followReply())
    expect(readFileSync(join(current.evidence, 'decisions.jsonl'), 'utf8')).toBe(decisionsText)
    expect(JSON.parse(readFileSync(join(current.evidence, 'verdict.json'), 'utf8')) as unknown).toEqual({
      mode: 'refresh',
      at: now.toISOString(),
      verdict: ok,
    })
  })

  it('refresh_reply_mismatch_or_missing_record_fails_naming_the_field', () => {
    const wrongTitle = followReply()
    const wrongSteps = followReply()
    const wrongCurrentStep = followReply()
    const wrongTime = followReply()
    const wrongDecisions = followReply()
    if (wrongTitle.kind === 'issue-follow') Reflect.set(wrongTitle.detail, 'title', 'Wrong title')
    if (wrongSteps.kind === 'issue-follow') {
      Reflect.set(wrongSteps.detail, 'steps', [...wrongSteps.detail.steps].reverse())
    }
    if (wrongCurrentStep.kind === 'issue-follow') Reflect.set(wrongCurrentStep.detail, 'currentStepId', 's3')
    if (wrongTime.kind === 'issue-follow') {
      Reflect.set(stepOf(wrongTime.detail, 1), 'timeSpent', { label: '1 min', milliseconds: 60_000 })
    }
    if (wrongDecisions.kind === 'issue-follow') Reflect.set(stepOf(wrongDecisions.detail, 0), 'decisions', [])

    for (const [field, reply] of [
      ['title', wrongTitle],
      ['steps', wrongSteps],
      ['currentStep', wrongCurrentStep],
      ['timeSpent', wrongTime],
      ['decisions', wrongDecisions],
    ] as const) {
      expect(refreshVerdictOf(reply, records())).toMatchObject({ ok: false, field })
    }
    expect(refreshVerdictOf(followReply(), records())).toEqual(ok)
    expect(refreshVerdictOf(followReply(), { ...records(), plan: { unavailable: 'missing' } })).toMatchObject({
      ok: false,
      field: 'title',
      reason: 'plan-record-missing',
    })
    expect(refreshVerdictOf(followReply(), { ...records(), decisions: { unavailable: 'missing' } })).toMatchObject({
      ok: false,
      field: 'decisions',
      reason: 'decisions-record-missing',
    })
  })
})
