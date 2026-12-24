import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const registered = vi.hoisted(() => [] as string[])

vi.mock('@cucumber/cucumber', () => ({
  Given: (pattern: unknown) => registered.push(`Given ${String(pattern)}`),
  Then: (pattern: unknown) => registered.push(`Then ${String(pattern)}`),
  When: (pattern: unknown) => registered.push(`When ${String(pattern)}`),
}))

vi.mock('../support/panel-host', () => ({}))

import '../steps/panel-operator-focus.steps'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const runScenario = (scenario: string, example = ''): void => {
  const reportPath = join(repoRoot, 'reports', 'cucumber', `panel-operator-focus-${scenario}${example.replace(/\W/g, '-')}.json`)
  const tags = ['@feature:panel-operator-focus', `@scenario:${scenario}`, ...(example === '' ? [] : [example])]
  mkdirSync(dirname(reportPath), { recursive: true })
  rmSync(reportPath, { force: true })
  const run = spawnSync('npm', ['run', 'bdd', '--', '--tags', tags.join(' and ')], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, CUCUMBER_REPORT_PATH: reportPath },
  })
  expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
  expect(readFileSync(reportPath, 'utf8')).toContain(`"name": "@scenario:${scenario}"`)
}

describe('panel-operator-focus step definitions', () => {
  it('registers_the_scenario_steps', () => {
    expect(registered.filter((entry) => entry.startsWith('Given '))).toHaveLength(24)
    expect(registered.filter((entry) => entry.startsWith('When '))).toHaveLength(14)
    expect(registered.filter((entry) => entry.startsWith('Then '))).toHaveLength(34)
  })
})

describe('panel-operator-focus T6 plan', () => {
  it('wide_title_verdict_above_agents_under_to_decide', () => {
    runScenario('S10')
  }, 30_000)

  it('seven_wide_steps_140_scroll_row_only', () => {
    runScenario('S15')
  }, 30_000)

  it('pressed_state_wide_step_and_button', () => {
    runScenario('S16')
  }, 30_000)
})

describe('panel-operator-focus T5 plan', () => {
  it('waiting_issue_card_opens_workspace', () => {
    runScenario('S9')
  }, 30_000)

  it('picker_heading_button_roles', () => {
    runScenario('S17')
  }, 30_000)

  it('refused_choice_message_refresh_selection', () => {
    runScenario('S18')
  }, 30_000)
})

describe('panel-operator-focus T8 plan', () => {
  it('labels_colours_consistent_views_layouts', () => {
    runScenario('S23')
  }, 30_000)

  it('rejected_plan_error_top_with_fix_no_empty', () => {
    runScenario('S19')
  }, 30_000)

  it('unreadable_workspace_reported_once', () => {
    runScenario('S20')
  }, 30_000)
})

describe('panel-operator-focus T7 plan', () => {
  it('pending_n_pending_blocking_first_warning', () => {
    runScenario('S24')
  }, 30_000)

  it('verdict_punctuated_scenarios_before_waiting', () => {
    runScenario('S22')
  }, 30_000)
})

describe('panel-operator-focus T2 plan', () => {
  it('failed_poll_keeps_snapshot_retrying_banner', () => {
    runScenario('S2', '@example:snapshot')
  }, 30_000)

  it('failed_poll_keeps_step_and_plan', () => {
    runScenario('S2', '@example:place')
  }, 30_000)

  it('second_tap_closes_compact_step', () => {
    runScenario('S12')
  }, 30_000)

  it('back_to_summary_closes_plan', () => {
    runScenario('S13')
  }, 30_000)

  it('opened_compact_plan_before_to_decide', () => {
    runScenario('S14')
  }, 30_000)
})

describe('panel-operator-focus T4 plan', () => {
  it('contradiction_pill_pluralises_claims', () => {
    runScenario('S8')
  }, 30_000)

  it('summary_segments_shape_labels', () => {
    runScenario('S21')
  }, 30_000)
})

describe('panel-operator-focus T3 plan', () => {
  it('long_request_text_expands_in_place', () => {
    runScenario('S3', '@example:request')
  }, 30_000)

  it('long_decision_reason_expands_in_place', () => {
    runScenario('S3', '@example:reason')
  }, 30_000)

  it('step_detail_heading_contradictions_first', () => {
    runScenario('S11')
  }, 30_000)
})

describe('panel-operator-focus T1 plan', () => {
  it('compact_attention_before_picker_issue_card_agents', () => {
    runScenario('S1')
  }, 30_000)

  it('send_sending_then_disabled_answered', () => {
    runScenario('S4')
  }, 30_000)

  it('blank_answer_not_sent_editable', () => {
    runScenario('S5')
  }, 30_000)

  it('picked_option_selected', () => {
    runScenario('S6')
  }, 30_000)

  it('one_tap_send_keyboard_open', () => {
    runScenario('S7')
  }, 30_000)
})
