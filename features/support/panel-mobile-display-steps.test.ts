import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

// Step definitions register at import time, which needs a cucumber run; stub the registry to load them here.
vi.mock('@cucumber/cucumber', () => ({
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

// The panel host renders the React Native panel; the registration check needs none of it.
vi.mock('../support/panel-host', () => ({}))

import '../steps/panel-mobile-display.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const featurePath = 'features/phase-9/panel-mobile-display.feature'

// The feature line of an Examples row, so one example of an outline runs alone.
const exampleOf = (cell: string): string => {
  const lines = readFileSync(join(repoRoot, featurePath), 'utf8').split('\n')
  const at = lines.findIndex((line) => line.replace(/\s+/g, ' ').trim() === `| ${cell} |`)
  expect(at, cell).toBeGreaterThanOrEqual(0)
  return `${featurePath}:${at + 1}`
}

// The feature line of a multi-column Examples row, found by its first cell.
const exampleStartingWith = (cell: string): string => {
  const lines = readFileSync(join(repoRoot, featurePath), 'utf8').split('\n')
  const at = lines.findIndex((line) => line.replace(/\s+/g, ' ').trim().startsWith(`| ${cell} |`))
  expect(at, cell).toBeGreaterThanOrEqual(0)
  return `${featurePath}:${at + 1}`
}

// Runs the selected scenarios through cucumber and checks the scenario ran and passed.
const runScenarios = (name: string, scenario: string, selectors: readonly string[]): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-mobile-display-${name}.json`)
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', ...selectors], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-mobile-display step definitions', () => {
  it('registers the scenario Given, When and Then steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(11)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(3)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(15)
  })
})

describe('panel-mobile-display T1 plan', () => {
  it('steps_list_vertically_with_no_horizontal_scroll_360', () => {
    runScenarios('s1-360', 'S1', ['--tags', '@feature:panel-mobile-display', exampleOf('360')])
  }, 30_000)

  it('steps_list_vertically_with_no_horizontal_scroll_430', () => {
    runScenarios('s1-430', 'S1', ['--tags', '@feature:panel-mobile-display', exampleOf('430')])
  }, 30_000)

  it('tapped_step_detail_shows_under_it_before_next_step', () => {
    runScenarios('s2', 'S2', ['--tags', '@feature:panel-mobile-display and @scenario:S2'])
  }, 30_000)

  it('same_snapshot_same_copy_order_markers_and_poll_phone_and_desktop', () => {
    runScenarios('s3', 'S3', ['--tags', '@feature:panel-mobile-display and @scenario:S3'])
  }, 30_000)

  it('denied_enumeration_one_row_labelled_current_workspace_only', () => {
    runScenarios('s4-denied', 'S4', [
      '--tags',
      '@feature:panel-mobile-display',
      exampleStartingWith('denied enumeration, one readable'),
    ])
  }, 30_000)

  it('twenty_rows_and_active_issues_not_shown_1', () => {
    runScenarios('s4-twenty', 'S4', ['--tags', '@feature:panel-mobile-display', exampleStartingWith('20 issues and 1 omitted')])
  }, 30_000)

  it('step_row_hit_area_at_least_44', () => {
    runScenarios('s7-step-row', 'S7', ['--tags', '@feature:panel-mobile-display', exampleOf('step row')])
  }, 30_000)

  it('agent_rows_and_clear_selection_hit_areas_at_least_44', () => {
    runScenarios('s7-agent-rows', 'S7', [
      '--tags',
      '@feature:panel-mobile-display',
      exampleOf('agent choice'),
      exampleOf('clear selection'),
    ])
  }, 30_000)

  it('step_rows_are_buttons_expanded_for_open_collapsed_for_other', () => {
    runScenarios('s10-rows', 'S10', ['--tags', '@feature:panel-mobile-display and @scenario:S10'])
  }, 30_000)

  it('to_decide_and_snapshot_errors_are_headers', () => {
    runScenarios('s10-headers', 'S10', ['--tags', '@feature:panel-mobile-display and @scenario:S10'])
  }, 30_000)
})

describe('panel-mobile-display answer controls', () => {
  it('options_answer_field_and_send_hit_areas_at_least_44', () => {
    runScenarios('s11', 'S11', ['--tags', '@feature:panel-mobile-display and @scenario:S11'])
  }, 30_000)
})

describe('panel-mobile-display T2 plan', () => {
  it('requests_in_snapshot_order_and_not_shown_count_ends_section', () => {
    runScenarios('s9', 'S9', ['--tags', '@feature:panel-mobile-display and @scenario:S9'])
  }, 30_000)
})

describe('panel-mobile-display T3 plan', () => {
  it('loading_refused_unreachable_show_fixed_copy', () => {
    runScenarios('s5', 'S5', ['--tags', '@feature:panel-mobile-display and @scenario:S5'])
  }, 30_000)

  it('next_successful_poll_shows_plan_again_after_failure', () => {
    runScenarios('s6', 'S6', ['--tags', '@feature:panel-mobile-display and @scenario:S6'])
  }, 30_000)

  it('hostile_issue_step_and_error_text_stripped_bounded_and_wrapping', () => {
    runScenarios('s8', 'S8', ['--tags', '@feature:panel-mobile-display and @scenario:S8'])
  }, 30_000)
})
