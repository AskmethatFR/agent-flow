import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type Baseline = { readonly ok: boolean; readonly missing: string | null }

// S8 (drift-e2e): the baseline of one target checkout — the #262 re-run's second finding was a target
// with no node_modules, so vitest could not resolve from the target itself (the 2026-12-14 comment on
// #240, a blocking request). The baseline fails when node_modules is absent, naming it.
export const baselineOf = (targetDir: string): Baseline =>
  existsSync(join(targetDir, 'node_modules'))
    ? { ok: true, missing: null }
    : { ok: false, missing: 'node_modules' }