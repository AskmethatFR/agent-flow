---
id: "answer-round-trip-run"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["follow-issue-run", "paseo-messaging", "answer-delivery", "answer-request", "paseo-agent-state", "paseo-api-version"]
answers:
  - "How is the Phase 4 exit run by hand: a real agent asks, a human answers from the panel, the agent resumes?"
  - "How are the answer instant, the resume instant and the seconds between them read?"
  - "Which path resumed the agent: the SDK wake or the responses.jsonl floor?"
  - "Where does the evidence of the run live, and what may be committed?"
  - "How is the no-resume case (S4) provoked, recorded and handed to the user?"
decided_in:
  - "#201"
  - "#202"
---

# Answer round-trip run: real agent, panel answer, resume, evidence

> **One-liner**: The runbook for the manual Phase 4 exit scenarios (`features/phase-4/answer-round-trip.feature` S1-S4): a real Claude Code agent raises a blocking request, the human answers from the panel with no terminal, and the evidence names the path that resumed the agent and the seconds it took, or says that none resumed it.
> **Links**: [[follow-issue-run]] (setup, launch, terminal rule, scan: linked never copied), [[paseo-messaging]] (the wake, the spike plugin log), [[answer-delivery]] (what the daemon writes and sends), [[answer-request]] (what the panel shows), [[paseo-agent-state]] (turn events), [[paseo-api-version]] (plugin install, panel entry).

**This runbook is written first; the run is the user's.** No lane runs Paseo or fills evidence. The evidence template is `docs/technical/paseo/evidence/answer-round-trip/TEMPLATE.md` and stays empty.

Every statement about Paseo behaviour below carries a source (`file:line`) or is marked **unverified**.

## Context

The feature is tagged `@manual`; the runner skips it (`cucumber.js:22`, `tags: 'not @manual'`). No BDD driver can make a real agent ask a real question and resume on a real Paseo desktop. The automated scenarios (`answer-delivery`, `answer-request`) prove the daemon writes the answer and hands the wake to a host double; they do not prove that the live host resumes the agent.

What the run settles: [[paseo-messaging]] recommends that the blocked agent ends its turn and that the adapter wakes it with a fixed steer message once the answer is in `responses.jsonl` (`messaging.md:73-78`), and observed the send into an idle agent only for a spike ping (`messaging.md:160-162`). [[answer-delivery]] builds that wake (`answer-delivery.md:39-40`). This run is the first time the wake meets a real blocked agent.

Prerequisites (the user must be present for the whole run):

| Item | Requirement | Source |
|---|---|---|
| Paseo | `>=0.11.4`; plugins enabled | `docs/technical/paseo/api-version.md:80` (trust model); the version floor is the project rule (`.claude/CLAUDE.md`, Architecture) |
| Panel plugin | installed from `<AGENT_FLOW_HOME>/panel`, status `running` | `follow-issue-run.md:40`, `api-version.md:126` |
| Spike plugin | `agent-flow-spike`, installed from `<AGENT_FLOW_HOME>/spikes/paseo`, **for timing only** | below |
| Runtime | Claude Code only | `follow-issue-run.md:33` |
| Agent Flow checkout, versions, workspace, capture settings, rule shim, first plan | as `follow-issue-run.md` section 1 | `follow-issue-run.md:37-45` |
| Spike plugin dependencies | run `npm install --ignore-scripts` in `<AGENT_FLOW_HOME>/spikes/paseo` **before** the `rev-parse`/`status` record of the checkout; `spikes/paseo` is outside the root workspaces | `api-version.md:122`; `package.json:9-16`. Whether the plugin installs and loads without it is **UNVERIFIED** (open point) |
| Only agent on the worktree | the run's agent is the **only** agent, active or archived, whose worktree is `<wt>`: the wake goes to the first `agents.list` entry on the worktree, and the panel's agent line reads that same entry | `docs/technical/decisions/answer-delivery.md:38`; `daemon/src/snapshot/agent-status.ts:33-43`. Whether archived agents still appear in that list is **UNVERIFIED** (open point) |

### The spike plugin: timing only, never sends

`paseo plugin install "<AGENT_FLOW_HOME>/spikes/paseo" --json` (form as `messaging.md:117`; `api-version.md:126`). The plugin's server entry registers **two** hooks (`spikes/paseo/index.server.ts:6-9`):

- `registerAgentStateHooks` (`spikes/paseo/server/agent-state-hooks.ts:18-47`): on `agent.turn_started` and `agent.turn_ended` (`:22`) it logs one JSON line `{source, event, agentId, status, turnActive, attentionReason}` (`:30-38`) for **every** agent on the daemon (`messaging.md:117`). It labels no agent and calls no `send`: the file holds a `log` call and a read, nothing else (`:24-39`). This is the timing source.
- `registerAgentMessageHooks` (`spikes/paseo/server/agent-message-hooks.ts:41-71`): the #27 ping. It calls `send` only for an agent that carries the label `agent-flow.message-target=27` (`:32-33`, `:58`, `:64`). **No agent in this run carries that label**, so it never sends. It is not the timing source and is not installed separately: it comes with the same plugin. Pre-check at setup and again right before the launch (a label can be set on any agent by any client, `messaging.md:116`): no active or archived agent carries that label (`messaging.md:116`). The command that lists labelled agents, active and archived, is **unverified**: `messaging.md:116` and `:138` state the check but name no command; `paseo ls --json` is the only listing call the docs show (`follow-issue-run.md:42`), and **unverified** whether it includes archived agents or prints labels. Record the command used and its output. A labelled agent would get a ping that could pose as a human message and spoil the path judgement of S3.

**Panel id collision (UNVERIFIED).** The spike plugin and the Agent Flow panel plugin register the same panel id `agent-flow`, title "Agent Flow", and the same command id `open-agent-flow`, "Open Agent Flow" (`spikes/paseo/index.client.tsx:4`, `:10`, `:16-17`; `panel/index.client.tsx:4`, `:10`, `:16-17`). No document records whether Paseo namespaces these ids per plugin, so which panel "Open Agent Flow" opens is unknown. Ruling (user): warn and verify, no code change. Before S1, open the panel and confirm it shows the To decide queue, not the empty spike panel. If it shows the spike panel, stop and record a setup defect (do not uninstall in the middle of a run: report it).

## 1. Setup (a terminal is allowed, and recorded)

Follow `follow-issue-run.md` section 1 for: the `<AGENT_FLOW_HOME>` checkout outside `<wt>` and its two recorded `rev-parse`/`status` outputs, versions, the Paseo workspace whose `cwd` is `<wt>`, `<wt>/.claude/settings.local.json`, the rule shim and the first plan (`follow-issue-run.md:37-45`). Differences for this run:

| Concern | Action |
|---|---|
| Request command rule | the agent files its request with `agent-flow-request` (`rules/blocking-requests.md:21-26`). `follow-issue-run.md:53` allows only the decision command. Add one anchored rule `Bash(node "${AGENT_FLOW_HOME:?}/capture/shared/bin/agent-flow-request.mjs" *)` to `permissions.allow`. **Unverified** that Claude Code's matcher accepts it on a request call (the same open point as `follow-issue-run.md:55`). If the app prompts on that call, approve once, never "always allow", under the limits of `follow-issue-run.md:57-60`; count the prompts and record them as a deviation |
| Plan | a step in progress for the agent's role is needed, or the command is refused (`rules/blocking-requests.md:7`, `:40`). Seed the plan as `follow-issue-run.md:45`, and the agent creates and starts its step by the rules of `rules/plan-steps.md` |
| Spike plugin | install as above, after the panel plugin and before the launch, so the agent's first `agent.turn_started` is logged. Record `paseo plugin ls` (both plugins `enabled`; two or more plugins coexist, `messaging.md:148`) |
| Pre-check | at setup and again right before the launch: (1) no agent carries the label `agent-flow.message-target=27` (`messaging.md:116`); record the listing command and its output (command unverified, section above); (2) the run's agent will be the only agent on `<wt>` (row above); record the listing. If (2) cannot be met, record it as a deviation for the user |
| Launch prompt | gives the agent a task that makes it raise one blocking request with the options `Use option A` and `Use option B` and end its turn, and to act on the answer in its next output (for example "print the chosen option, then stop"). The prompt as sent is recorded, home paths replaced by `<home>` (`follow-issue-run.md:70`). The wording is the user's; the request's type, text and options come from the agent (`rules/blocking-requests.md:28-32`) |

## 2. Run, mapped to the scenarios

A **terminal** is as defined at `follow-issue-run.md:77`: any shell session the operator types into, the Paseo app's own terminal included. The screenshot tool and a graphical editor are not terminals. **From the agent's launch to the resume, no terminal** (S2).

| Step | Scenario | Operator action | Observed and recorded |
|---|---|---|---|
| 1 | S1 | Launch the agent from the Paseo app, in the workspace whose `cwd` is `<wt>`, in the default or accept-edits mode (`follow-issue-run.md:68-69`). Open the panel: Ctrl+K, "Open Agent Flow" (`api-version.md:129`), and confirm it shows the To decide queue, not the empty spike panel (panel id collision, section above) | the mode used; the launch time; the panel check |
| 2 | S1 | Wait for the agent to raise its request and end its turn. It must not poll (`rules/blocking-requests.md:39`; `request-capture.md:40`) | the To decide queue lists the request with its waiting time ([[queue-snapshot]]; `features/phase-4/to-decide-queue.feature` S1); a screenshot of it (time from the file's own timestamp, as `follow-issue-run.md:79`) |
| 3 | S1 | Check that the agent is stopped: the panel's agent line on the step reads `stopped` (`follow-issue-run.md:109`: `idle`, `error` or `closed` show `stopped`) and the Paseo app's own status indicator shows the idle status | the panel line and the app's status text, in the same screenshot as step 2 (cropped at capture time, with no other project or agent title, as `follow-issue-run.md:81`) |
| 4 | S2 | Type or pick `Use option B` in the request's answer field and press Send. A tap on an offered option fills the field (`answer-request.md:32`). Do not open a terminal, and do not type in the Paseo agent's input | the panel's reply: "Answer sent." or "Answer saved. The agent was not woken." (`answer-request.md:32`), shown under the request while it is listed, and as "Last answer to: <request text>" after the rows once the request has left the queue (`answer-request.md:36`); a screenshot of whichever shows |
| 5 | S2 | Watch the agent in the Paseo app. **Do not touch it for 120 s** (section 4) | whether it starts a new turn on its own, and what its next output says: it must act on `Use option B` |
| 6 | S2 | Say, in writing in the evidence: "I did not open a terminal between the launch and the resume" | the attestation line |
| 7 | S3 | Terminal allowed again. Read the two instants (section 3), fill the evidence copy, scan, hand over (sections 5, 6) | the evidence file |

What the daemon does between steps 4 and 5, for reading the evidence: it appends `{id, at, answer}` to `responses.jsonl` first, then sends one content-free steer wake to the most recently updated agent on the worktree, and never waits for the send (`answer-delivery.md:35`, `:38-39`, `:63`; `answer-request.md:31`). It sends nothing to an agent with a pending permission, and a failed or absent wake leaves the answer in the file (`answer-delivery.md:42`, `:58`). A resume that follows is the SDK wake; a resume that needs a nudge is the floor (section 4).

## 3. The two instants and the seconds

| Value | Definition | Where it is read |
|---|---|---|
| **answered_at** | the `at` of the `responses.jsonl` line whose `id` is the request id | `<wt>/.agent-flow/responses.jsonl`, read with a graphical editor or after the terminal is allowed again (step 7). The daemon writes `at` from its clock (`answer-delivery.md:37`) as `now().toISOString()` (`daemon/src/answer/answer-request.ts:141`): UTC with milliseconds |
| **resumed_at** | the time of the **first** `agent.turn_started` log line of the run's agent (matched by `agentId`) whose time is later than answered_at | the log of the spike plugin: `paseo plugin logs agent-flow-spike` (`agent-state.md:27`; `api-version.md:128`; `messaging.md:119`). Each line is prefixed with a UTC time to the millisecond (`api-version.md:128`; `messaging.md:134`, `:141-144`). A steered wake into an idle agent logs an `agent.turn_started` (`messaging.md:143`, `:153`) |
| **seconds** | `resumed_at - answered_at`, in seconds, to the millisecond | computed by the operator; both values are UTC |

Notes:

- The log is the plugin's stdout (`agent-state.md:27`). **Unverified**: how long the daemon keeps it, and whether `paseo plugin logs` shows past lines or only new ones. Read it right after the resume, and if the run's lines are not there, record resumed_at and seconds as "not readable" and note the gap as a deviation. The resuming path is still named from the nudge field (SDK wake or floor, section 4); `none` is never used for missing evidence. S3 then fails on the missing seconds (section 4 verdict).
- **Unverified**: that the plugin log's time and the daemon's `at` come from the same clock. Both are produced on the daemon host (the plugin runs there, `api-version.md:80`), which makes it likely.
- **Unverified**: that the log time carries the date. `api-version.md:128` shows a time with `Z` and no date. The two instants are compared on the same UTC day; a run that crosses midnight UTC is repeated.
- The agent is identified by its id: from the Paseo app, or `paseo ls --json` at step 7 (`follow-issue-run.md:42` uses that call). Other agents' lines are counted, never quoted (`messaging.md:123-124`).
- `agent.turn_started` fires on any new turn of the agent, whatever started it: **unverified**. `agent-state.md:54` is only the hook-registration row and says nothing on the cause of a turn; `messaging.md:143`, `:153` show it logged for a steered wake into an idle agent, and nothing shows it for a nudge. The log line has no field naming the cause (`agent-state-hooks.ts:30-38`). The path is therefore decided by the next section, not by the log line.

## 4. Path, bound and verdict

| Path | Definition | Goes to |
|---|---|---|
| **SDK wake** | the agent resumed with **no human message in between**: no nudge in the Paseo app between the answer and the resume | the evidence only; S3 passes |
| **floor** | the agent resumed **after a nudge in the Paseo app** (a human typed into the agent). The answer was in `responses.jsonl`; the human message, not the wake, started the turn | the **user** (kill ruling, section 5); S2 is the user's to rule, below. The floor is the path `messaging.md:164` keeps for a wake that is not sent or is lost |
| **none** | the operator ended the wait with no resume (the 120 s is only an observation point, below) | A real run that ends here (an unplanned `none`) is recorded `none` with `provoked` `no`; S2 and S3 fail; it goes to the user with the kill ruling (section 5). After the reply "Answer saved. The agent was not woken." S4's statement applies (section 7); after "Answer sent." it is not S4 evidence |

**The 120 s bound: one rule.** After Send (step 4), the operator does not touch the agent and watches for 120 s. The 120 s is counted from the panel's reply (the stopwatch starts when the reply shows, either reply), **not** from `answered_at`; it is only an observation point, not a pass line. The exact `seconds` is computed at step 7 from the two instants of section 3. The bound is the #201 ticket's. For scale, the SDK's own ack waits up to 60 s for a run to start (`messaging.md:51`).

- A resume with no nudge is **SDK wake**, whatever the seconds: inside 120 s or after it. Record `seconds` as computed; a resume after 120 s is a deviation for the user, not a different path.
- At 120 s with no resume, the operator may keep waiting. Only if the operator chooses to nudge the agent once in the Paseo app (to learn whether the answer is read from the file), record nudge `yes`. The nudge text is fixed and neutral: `continue`, with no answer content. Record the nudge instant (the screenshot's own timestamp). A resume after that nudge is **floor**, and the run goes to the user (kill ruling, section 5). A first `agent.turn_started` **before** the nudge reads as an **SDK wake** (the path rule above), whatever happens after.

The nudge is the **only** way a human message can sit between the answer and the resume, so the operator records `nudge yes/no` honestly at the time. A cross-check, run at step 7 and recorded as match yes/no only: the agent's activity (`paseo logs <agent>`) holds a user message equal to the wake text `agent-flow: a response to request <id> is available; read it from responses.jsonl` (`answer-delivery.md:39`) and no other user message after the answer. The same cross-check was used for the spike ping (`messaging.md:120`, `:147`). **Unverified** for the Phase 4 wake: the wake text is built by core (`answer-delivery.md:40`), and the Paseo provisional-title rule may show it as the agent's title (`messaging.md:101`).

**Verdict per scenario.**

| Scenario | Pass when | Fail when |
|---|---|---|
| S1 | the queue lists the request with a waiting time, and the agent is shown stopped | no request after the agent ended its turn; no waiting time; the agent shown `running` or with no agent line |
| S2 | (a real run only, never a provoked file, section 7) no terminal attested; the answer was sent from the panel; the agent resumed and its **next output acts on `Use option B`** | a terminal was opened; the panel refused the answer; the agent did not resume (`none`, an unplanned no-wake included); it resumed but its output does not act on the answer |
| S3 | (a real run only, never a provoked file, section 7) the evidence names the path (SDK wake or floor) and gives the seconds between answered_at and resumed_at | the path or the seconds is missing (`none` included), or an instant is read from anything else than the two sources of section 3 |

On a **floor** run S1 and S3 are judged as written (the path is named, the seconds given), but S2 is **the user rules**, not pass: the human message, not the answer, may have started the turn. It is not a proof of the SDK wake; it goes to the user (kill ruling, section 5), and the verdict of the Phase 4 exit is the user's.

## 5. Evidence

| Rule | Detail |
|---|---|
| Location | `docs/technical/paseo/evidence/answer-round-trip/` |
| Name | one file per run: `<YYYY-MM-DD>-run-<n>.md`, a filled copy of `TEMPLATE.md`; its screenshots `<YYYY-MM-DD>-run-<n>-<what>.png` (for example `-s1-queue-and-stopped-agent.png`, `-s2-answer-sent.png`, `-resume-view.png`). The template itself is never filled |
| Kept | the filled copy (the fields of `TEMPLATE.md`, its setup record, the agent's own log lines with a truncated id, the captures) |
| Log lines | quote from `paseo plugin logs agent-flow-spike` only the run's agent's `agent.turn_ended` before the answer and `agent.turn_started` at the resume, its id truncated to 8 characters + `…`; count the other agents' lines, never quote them; never paste a `Lifecycle hook … failed` block; no `workspaceId`, no home path, no `cwd` (the redaction rule, `messaging.md:123-130`) |
| Kill ruling | the user's only: filled by the user, in their own words, with a date. The operator and QA leave it empty and hand the file over; the run never decides, suggests or pre-fills it |
| Who commits | the operator hands the folder over; the orchestrator commits it after QA's verdict. Whether the user fills the kill ruling before or after that commit is an open point |

## 6. Scan before any commit

Until scanned, every evidence file stays in a folder **outside** `<wt>` and outside the repository (`follow-issue-run.md:121`).

1. Scan every text file for secrets and home paths with the patterns of `spikes/capture/shared/secrets.mjs:1-19` (`tokenPatterns`, `pathLeakPatterns`), the same patterns as `follow-issue-run.md:121` and `docs/technical/capture/real-issue-run.md:96`. The module also exports `findLeaks(text)` (`:19`), which returns the sources of the patterns that hit. **Unverified** that it was run over a markdown evidence file in this form; the operator may equally scan with the same patterns by any tool.
2. Review every screenshot by eye for home paths, tokens, other projects and agent titles (`follow-issue-run.md:121`).
3. Replace a home path in the setup record and the prompt by `<home>` (`follow-issue-run.md:122`).
4. On a hit, commit the hash only, never the file or the image (`follow-issue-run.md:123`).

## 7. S4: the provoked no-resume run

S4 asks what the evidence says when **no path** resumes the agent. A real failure cannot be waited for, so the operator **provokes** it in a separate run (own evidence file). The run records; the kill ruling is the user's (section 5).

**Provoking an answer that no wake can reach.** The wake is refused when the agent read right before the send has `archivedAt` set, `status` `closed`, `attentionReason` `permission`, or `pendingPermissions` that is not an empty list (`core/src/agent-state/wake.ts:20-24`; `answer-delivery.md:58`, `:64`). The answer is then saved with no wake (`docs/technical/decisions/answer-delivery.md:58`, `:64`; `core/src/agent-state/wake.ts:23-24` for `archivedAt` and `closed`). Simplest provocation: archive the agent after it has raised its request and ended its turn, then answer from the panel. That archiving stops a wake is **UNVERIFIED** live: `wake.ts:23` refuses on `archivedAt`, but no document shows how the host reports an archived agent, nor whether the request still shows in the queue. `messaging.md:99` says a send to an archived agent unarchives it (`agent-prompt.js:170-180`, as cited there), so a wrong guess about `archivedAt` would show as a resume plus an unarchived real agent. How the operator archives or closes the agent is **UNVERIFIED**: `messaging.md:121` says "archive or kill the target" and names no command or app control; record the one used. A pending permission is a second provocation (`wake.ts:21-22`), not preferred here: it leaves the agent waiting on the human, so it mixes two causes.

| Step | Operator action | Observed and recorded |
|---|---|---|
| 1 | Setup and launch as sections 1-2, steps 1-3 (queue shows the request, agent stopped) | as S1 |
| 2 | Provoke: archive or close the agent, with no message to it. Record how | the action, the time, the agent's state shown after it |
| 3 | In the panel, answer `Use option B` and press Send. No terminal, nothing typed in the agent's input | the reply, under the request or as "Last answer to: <request text>" (`answer-request.md:36`). Expected: "Answer saved. The agent was not woken." (`answer-request.md:32`). Any other reply or a refusal: the provocation did not hold (Recording) |
| 4 | Observe 120 s from the reply, without touching the agent (the observation point of section 4, not a pass line) | whether a new turn starts; the spike plugin log lines of the agent, as section 3 |
| 5 | If nothing resumed, end the wait. Terminal allowed again | resumed_at and seconds left empty; path `none` (section 4: the operator ended the wait with no resume) |

**Recording.** `none` is recorded only when the operator ends the wait with no resume, per the single rule of section 4, which this section does not change. If the provocation did not hold (another reply than "Answer saved. The agent was not woken.", or the agent resumed), that is a deviation recorded for the user: repeat the provocation. Such a file is never S4 evidence. The evidence says in words: "Neither path resumed the agent: the answer is in `responses.jsonl` and no wake reached the agent." It marks `provoked` `yes` and states the provocation used. The same statement applies to an unplanned `none` in a real run (section 4), marked `provoked` `no`. A provoked run proves nothing about an organic failure of the SDK wake: the evidence says so.

**Which scenarios a provoked file is judged on (user ruling).** A provoked evidence file is read for S1 and S4 only. S2 and S3 are N/A for that file: they belong to the real run (#201), and the fail conditions of S2 and S3 in section 4 are never applied to it (a provoked file has no resume, so "the agent did not resume" is its expected outcome, not an S2 fail). A real file with an unplanned `none` is judged on S2 and S3 too (both fail, section 4).

**S4 verdict.**

| Pass when | Fail when |
|---|---|
| S1 passes as in section 4; in a provoked run the panel reply was "Answer saved. The agent was not woken."; no resume was seen in the wait; the evidence says that neither path resumed the agent, marks `provoked` (`yes` for a provoked run, `no` for an unplanned `none`), and leaves `kill ruling` empty for the user | S1 fails as in section 4; the evidence does not say that neither path resumed the agent; `kill ruling` is filled by anyone but the user, or carries no date |

An unplanned `none` after "Answer saved. The agent was not woken." is judged on this table too. After "Answer sent." it has no S4 verdict: S2 and S3 fail and it goes to the user with the kill ruling (section 4).

## Rulings recorded (user)

- Reading the resume instant with `paseo plugin logs agent-flow-spike` after the resume, at step 7, does not break S2's "no terminal": the rule covers the launch to the resume.
- One evidence file per run, `<YYYY-MM-DD>-run-<n>.md`, plus its screenshots `<YYYY-MM-DD>-run-<n>-<what>.png`, is accepted (section 5).
- "The agent is stopped" is read from the panel's agent line and the Paseo app's own status indicator, not from `paseo ls` (step 3).
- The "Results" section stays an open point (below).

## Consequences / Constraints

- **MUST**: the user is present, and the run follows sections 1 to 6 as written, and section 7 for S4; a deviation is recorded, never absorbed.
- **MUST**: the agent is launched from the Paseo app in the workspace on the item worktree, and no terminal is opened from the launch to the resume.
- **MUST**: answered_at is the `at` of the `responses.jsonl` line and resumed_at is the spike plugin's `agent.turn_started` line of that agent; no other source.
- **MUST**: name the path and give the seconds; a floor result goes to the user (section 5).
- **MUST**: the spike plugin is installed for timing only: no agent carries `agent-flow.message-target=27`.
- **MUST NOT**: use `bypassPermissions` or a full-access mode (`follow-issue-run.md:69`).
- **MUST NOT**: copy evidence into the repository before the scan; commit a file that hit.
- **MUST**: the planned S4 run is a separate provoked run, marked `provoked` `yes`; an unplanned `none` in a real run is marked `provoked` `no` (section 4).
- **MUST NOT**: fabricate or fill a result in `TEMPLATE.md`, or state a result in this runbook.
- **Out of scope**: the cases `none` leads to after the user's kill ruling, OpenCode, any change to `core`, `daemon`, `panel` or `capture`.

## Open questions / Gaps

- [ ] Where and how long the spike plugin's log is kept, and whether `paseo plugin logs` returns past lines (section 3).
- [ ] Whether the log line's time carries a date, and whether it shares the daemon's clock (section 3).
- [ ] Whether a figure should replace the 120 s observation point (section 4). It is counted from the panel's reply, not from `answered_at` (ruled).
- [ ] Whether Claude Code's matcher accepts the anchored request-command rule (Context, section 1).
- [ ] Whether the `paseo logs <agent>` cross-check shows the Phase 4 wake as a user message (section 4).
- [ ] Whether Paseo namespaces panel and command ids per plugin, given the spike plugin and the panel plugin both register `agent-flow` / `open-agent-flow` (Context, the spike plugin). Until known, the operator checks which panel opens.
- [ ] How the operator archives or closes the agent for S4, and whether an archived agent's request still shows in the queue (section 7).
- [ ] The command that lists agents carrying a label, active and archived, and whether `paseo ls --json` includes archived agents or prints labels (Context, the spike plugin).
- [ ] What starts an `agent.turn_started` (the wake, a human message, or both) (section 3).
- [ ] Whether `findLeaks` was run over a markdown evidence file in this form (section 6).
- [ ] Whether archiving the agent blocks the wake, or a send unarchives it (`messaging.md:99`), and whether archived agents still appear in `agents.list` (section 1, section 7).
- [ ] Whether the spike plugin installs and loads without `npm install --ignore-scripts` (section 1).
- [ ] Whether the user fills the kill ruling before or after the evidence is committed (section 5).
- [ ] Section for results (ruled by the user: stays an open point, no results table in this runbook): filled by the Architect once QA has judged a run.
