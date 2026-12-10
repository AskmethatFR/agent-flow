# Answer round trip: evidence of one run

Copy this file to `<YYYY-MM-DD>-run-<n>.md` in this folder and fill the copy. This template stays empty. Runbook: `docs/technical/paseo/answer-round-trip-run.md` (section references below point there). Scan the copy for secrets and home paths before it leaves the folder outside the repository (section 6).

| Field | Value |
|---|---|
| Date (UTC) | |
| Paseo version (daemon, CLI, desktop app) | |
| Agent runtime | Claude Code (the only runtime of this run) |
| Claude Code version | |
| Agent Flow commit (`<AGENT_FLOW_HOME>`, before and after) | |
| Provoked run (yes / no) | |
| Provocation used (S4 only: how the agent was archived or closed, the time, the agent's state shown after it) | |
| Request id | |
| Request waiting time shown in the To decide queue (S1) | |
| Agent shown stopped before the answer (panel agent line and Paseo app status text, S1; yes / no) |  |
| Answer text sent from the panel | |
| Panel reply after Send ("Answer sent." or "Answer saved. The agent was not woken."; under the request or as "Last answer to: ...") | |
| answered_at (`at` of the `responses.jsonl` line, UTC) | |
| resumed_at (`agent.turn_started` log line of the agent, after answered_at, UTC) | |
| seconds (resumed_at - answered_at) | |
| Resuming path (SDK wake / floor / none) | |
| Nudge in the Paseo app between the answer and the resume (yes / no; text sent, fixed `continue`) | |
| Nudge instant (UTC, from the screenshot's timestamp; empty if no nudge) | |
| Cross-check: the wake text is the only user message after the answer (`paseo logs <agent>`; match yes / no) | |
| Terminal opened between the agent start and the resume (yes / no) | |
| Attestation sentence ("I did not open a terminal between the launch and the resume") | |
| Next output acted on the answer (yes / no) | |
| Result (S1, S2, S3, S4: pass / fail, one line each; a provoked file gives S1 and S4 only, S2 and S3 are N/A) | |
| No-resume statement (S4 and an unplanned `none`): "Neither path resumed the agent: the answer is in `responses.jsonl` and no wake reached the agent." and, for a provoked file, "A provoked run proves nothing about an organic failure of the SDK wake." | |
| Deviations | |
| Kill ruling (the user's only: in their own words, with a date; the operator and QA leave it empty) | |

## Setup record

| Item | Value |
|---|---|
| Versions, settings file, mode | |
| Prompt as sent (home paths as `<home>`) | |
| `paseo plugin ls` (both plugins enabled) | |
| Panel check: the panel shows the To decide queue, not the spike panel (yes / no) | |
| Label pre-check (`agent-flow.message-target=27`), at setup and before the launch: command and output | |
| Only agent on the worktree (active and archived): listing | |

## Agent log lines (only the run's agent, id truncated to 8 characters + `…`)

| UTC time | Line (`agent.turn_ended` before the answer, `agent.turn_started` at the resume) |
|---|---|
| | |

Other agents' lines: count only, N = ____. `Lifecycle hook … failed` blocks: count only, N = ____.

## Captures

| File | Which capture: S1 queue and stopped agent / S2 answer sent / resume view / S4 provocation / S4 answer saved |
|---|---|
| | |

## Scan (section 6)

| Check | Result |
|---|---|
| Text files scanned for secrets and home paths | |
| Screenshots reviewed by eye | |
| Hits (hashes only, never the file) | |
