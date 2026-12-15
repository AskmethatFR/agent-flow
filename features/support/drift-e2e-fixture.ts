import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { buildSnapshot } from '@agent-flow/core/snapshot'
import type { Snapshot, SnapshotFiles } from '@agent-flow/core/snapshot'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

// The recorded normal run of issue #77: the plan the drift-e2e feature re-runs live from (drift-e2e/S2).
const recordedPlanFile = join(
  repoRoot,
  'docs/technical/capture/evidence/real-issue-run/claude-code/plan.json',
)

// The operator's standard-steps.json of the normal run, naming "2. Cross-review" (drift-e2e/S2's Given).
const operatorStandardSteps = JSON.stringify({ titles: ['2. Cross-review'] })

// The captured files of the normal run: the recorded plan and the operator's titles, and nothing else —
// no scope run, no git changes, no facts (drift-e2e/S2's When clause).
const capturedFiles = (): SnapshotFiles => ({
  plan: readFileSync(recordedPlanFile, 'utf8'),
  standardSteps: operatorStandardSteps,
})

// DriftRun: the snapshot the harness builds for one run's captured files, exposing the queue, the
// per-step looping marks and the per-step evidence.
export const normalRunSnapshot = (now: Date): Snapshot => buildSnapshot(capturedFiles(), now)

// S2 (drift-e2e): the Touches of issue #77 as the pm role records them. The recorded plan.json holds no
// paths, so the fixture names the entries the recorded scope run carries; the provoked edit sits outside
// every entry.
export const recordedTouches = ['core/src/drift/**', 'features/phase-5/**']

// S2: one git command in the sandbox repo, its config and environment as out-of-scope.steps.ts runs them.
const gitIn = (dir: string, ...args: string[]): string => {
  const run = spawnSync(
    'git',
    ['-c', 'user.name=Agent Flow', '-c', 'user.email=agent-flow@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } },
  )
  if (run.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${run.stderr}`)
  return run.stdout.trim()
}

// S2: one line of scope-runs.jsonl as the pm role records it (scope-runs.md): the invoker, the recorded base
// commit, the target ref and the scope text — issue #77 with `paths`, its Touches.
export const scopeRunsOf = (paths: readonly string[], base: string, target = 'origin/main'): string =>
  `${JSON.stringify({
    at: '2026-12-10T09:00:00.000Z',
    invoker: 'pm',
    base,
    target,
    scope: JSON.stringify({ issue: '#77', paths }),
  })}\n`

export type SandboxRepo = {
  readonly dir: string
  // The recorded base commit: the single commit the sandbox holds before the uncommitted edit.
  readonly base: string
  // The -z output of `git diff --name-only -z <base>` the daemon runs from that base.
  readonly gitChanges: string
}

// S2: a real git working tree — one commit at the recorded base, then one uncommitted edit of `editedPath`,
// and the paths git lists from that base.
export const sandboxRepo = (editedPath: string): SandboxRepo => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'drift-e2e-sandbox-')))
  mkdirSync(join(dir, dirname(editedPath)), { recursive: true })
  writeFileSync(join(dir, editedPath), 'at the base\n')
  gitIn(dir, 'init', '-q', '-b', 'work')
  gitIn(dir, 'add', '-A')
  gitIn(dir, 'commit', '-q', '-m', 'recorded base')
  const base = gitIn(dir, 'rev-parse', 'HEAD')
  writeFileSync(join(dir, editedPath), 'edited outside the scope\n')
  return { dir, base, gitChanges: gitIn(dir, 'diff', '--name-only', '-z', base) }
}

// S2: the snapshot of one run whose captured files also carry the host's record of a scope run and the paths
// git lists (the Given and When clauses of drift-e2e/S2).
export const provokedRunSnapshot = (
  now: Date,
  provoked: Pick<SnapshotFiles, 'scopeRuns' | 'gitChanges'>,
): Snapshot => buildSnapshot({ ...capturedFiles(), ...provoked }, now)

// S3 (drift-e2e): the recorded plan of issue #77 with one step the agent proposed after the plan
// started, appended to the six recorded planned steps.
export const planWithProposedStep = (): string => {
  const plan = JSON.parse(readFileSync(recordedPlanFile, 'utf8')) as { steps: readonly unknown[] }
  return JSON.stringify({
    ...plan,
    steps: [
      ...plan.steps,
      { id: '7', title: 'Refactor the logger', role: 'dev-a', status: 'todo', origin: 'proposed', startedAt: null, endedAt: null },
    ],
  })
}