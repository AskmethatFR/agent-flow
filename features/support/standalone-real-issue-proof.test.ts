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
  captureCheckpoint,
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
  confidence: 'high' as const,
}
const planText = JSON.stringify(plan)
const decisionsText = `${JSON.stringify({
  at: '2026-12-20T09:15:00.000Z',
  step: 's1',
  kind: 'decision',
  ...loggedDecision,
})}\n`
const ok = { ok: true, field: null, reason: null }
const roots: string[] = []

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
        decisions: [loggedDecision],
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

const captureOptions = (mode: 'launch' | 'refresh', current: ReturnType<typeof fixture>) => ({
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
