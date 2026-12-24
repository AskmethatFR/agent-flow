# Tooling backlog

Internal tooling needs (scripts, hooks, commands). Never filed as GitHub issues.

## 2026-10-27 — TDD audit and stall watch blind to OpenCode lane transcripts (observed on #32)

`tdd_audit.py` matches tool calls named `Bash` only; OpenCode's harness records
shell calls as `shell`, so every audit on an OpenCode lane reports `no-runs`
whatever the lane actually ran. `subagent_stall_watch.py` inherits the same
transcript-shape blind spots: it fires `stall` on worktree file-tool calls the
permission layer blocks (`external_directory`) while the lane is healthy, and
`watch-inconclusive` on lanes that completed normally. Observed across six
lanes on #32 (three `no-runs` audits, four false `stall` alerts, two
`watch-inconclusive` on completed lanes). Fix: accept `shell` alongside `Bash`
when parsing transcripts, and treat a permission-blocked tool call as a
non-idle event. Related: lane read access to `team-context/contracts/*.md` is
denied, so lanes fall back to the contract text embedded in their spawn.

## 2026-11-05 — `tdd-run.sh` misroutes scoped runs under workspace packages; `--mutate` blind to JS (observed on #79)

`detect_family` walks up from the test file and stops at the first
`package.json`, so a workspace package without its own vitest config (here
`capture/opencode`) is classified `npm-test` and a scoped run dies with
`Missing script: "test"`. Fix: prefer a repo-root `vitest.config.*` over a
nearest `package.json` without test config. Separately, `--mutate` prints
`MUTATION_SCORE: not_applicable (javascript)` although StrykerJS is configured
(`stryker.config.json`, threshold 100) — wire Stryker as the JS mutation tool or
name the project-level gate explicitly. Workaround in use on #79: scoped runs
via `npx vitest run <file> -t <name> --bail=1 --reporter=dot
--passWithNoTests=false` from the repo root, mutation via `npx stryker run`.

Re-observation on #79 of the 2026-10-27 blind spot: `tdd_audit.py:873-874`
pairs only tool calls named `Bash` while OpenCode records `shell` (74 such
calls went unread in one lane's transcript → false `no-runs`), and the stall
watch fired `stall` on already-completed/cancelled lanes. Same fixes apply.

## 2026-11-07 — jbcontext-first gate blocks the decision command (observed on #80)

The `jbcontext-first` PreToolUse gate refused a lane's `agent-flow-decision.mjs`
call (the `rules/decision-logging.md:27` template) because the lane had not run
a semantic search yet. The template embeds `$(git rev-parse --show-toplevel)`
and a `cat` heredoc, which the gate reads as code discovery. The decision is
lost unless the lane retries after a search. The gate also refuses a plain
`grep -c` on a named file in the worktree. Fix: exempt commands that invoke
`agent-flow-decision.mjs`, and lookups in named files, from the gate.

## 2026-11-09 — a fresh worktree has no dependencies and the lane tooling assumes it does (observed on #20)

A new worktree has no `node_modules`, and a Dev lane may not install, so the
first Dev spawn on #20 ended `blocked` with no code written. Three tools made
it worse: bare `npx cucumber-js` resolved to a dependency-confusion placeholder
package instead of the project binary, `tdd-run.sh <file>::<name>` runs from
`panel/` where no vitest config exists (`Missing script: "test"`), and
`deploy/run-tests.sh`, named in the QA and Dev-B spawn prompts, does not exist
in this repo. Fix: a worktree-start step that runs `npm ci` from the lockfile,
`tdd-run.sh` resolving the vitest root for a JS repo, and the spawn prompts
naming `npm test` / `npm run bdd` where `deploy/run-tests.sh` is absent.

## 2026-11-09 — a wall-clock perf-ratio test flakes under load, and scoped `tdd-run.sh` still misses the vitest root (observed on #101)

`core/src/snapshot/snapshot.test.ts` ("costs no more than a plan with a short
start when an early start is huge") compares two timed runs against a fixed
ratio. It failed in both full runs of the Dev lane under load (553 against a
limit of 480) and passed alone and in every orchestrator run. A timing ratio
is not a deterministic oracle. Fix: count the work (calls or iterations)
instead of the clock, or retry-and-median the timing. Separately, `tdd-run.sh
<file>::<test>` still resolves to the `core` workspace, which has no `test`
script, so the Dev lane ran scoped tests with `npx vitest run <file>` and the
audit read its reds as `unknown`/`unattributed` (`shape-mismatch`). Same
cause as the entry above: the wrapper does not find the vitest root of this
repo.

## 2026-11-09 — tower seeds `.agent-flow/plan.json` at worker start (needed by #78 AC10-AC14)

The repo side shipped on #78: `agent-flow-plan` exits 3 on another issue's plan,
leaves a same-issue plan untouched (exit 0), exits 1 on invalid input, 2 on usage.
The tower side lives in `/home/dev/.claude/lib/tower.py` (with `team_queue.py` and
`PROTOCOL.md` § "Control tower"), outside this repo, and no scenario here can run it.
To deliver there:

- Install signal: `AGENT_FLOW_HOME` set and non-empty in the tower's environment;
  unset or empty means no seed and an unchanged start (AC14). A global export seeds
  every project the tower starts, and the variable must name a checkout no worker
  slot can write to.
- Order: after the slot is ready, before the workspace is created and before the
  agent's first prompt (AC10). A failed seed starts no agent, counts no worker, and
  reports the worker as `unknown: seed-failed` (AC12).
- Call `node <AGENT_FLOW_HOME>/capture/shared/bin/agent-flow-plan.mjs <slot> <n> <title>`
  from the Agent Flow checkout, never the copy in the slot (no dependencies installed).
  The title comes from the issue list the tower already reads, goes in as one argv
  element (no shell) and is never printed or sent.
- Exit 0 proceeds; exit 3 is "a plan exists": proceed only when it names the same
  issue (the launcher already returns 0 for that case), so exit 3 means another
  issue's plan and the worker is `unknown: seed-failed`. The tower never parses stderr.
  Exit 1 covers invalid input and crashes alike, so it cannot tell them apart.
- Follow-up: clearing a finished ticket's `.agent-flow/` so a slot can be reused for
  the next ticket.

## 2026-11-23 — Stryker never mutates the JSON schemas, so a loosened keyword goes unseen (observed on #125)

`core/schemas/*.schema.json` carry rules (`pattern` anchors and ranges, `type`,
`minLength`, `enum`) that Stryker cannot mutate: it mutates source files only.
QA hand-mutated `verified-facts.schema.json` on #125 and 14 mutants survived the
core tests. Fix: a script that, for each `core/schemas/*.schema.json`, removes
each keyword in turn and loosens each anchor and character range (`^`, `$`,
`[0-5]` to `[0-9]`, `\\.` to `.`), runs the core tests after each change,
restores the file, and reports every mutant the tests did not kill. Run it from
the target repo at the feature barrier of a ticket that adds or changes a schema.

## 2026-11-30 — TDD provenance was unmeasurable, and is still half-blind under OpenCode (found on #129)

Three separate defects, all in the `agentic-skills` harness, all producing a
green-looking signal that carried no information:

1. **OpenCode never delivers the edit `PostToolUse`, so edits are never logged.**
   `tdd_guard.py` (PreToolUse) only gates; edits are recorded by `tdd_record.py`
   on `PostToolUse(Edit|Write)` (`claude/hooks/tdd_record.py:113-128`). Under
   OpenCode that event never arrives, so a lane that followed TDD logged
   `EDITS: test 0, prod 0` — always. Every lane in the #116 and #129 sessions
   showed this, including lanes in merged PRs. **Still open**: the fix belongs in
   `opencode/plugin/index.ts` (or whichever hook OpenCode does fire for a file
   write), not in the guard.
   - **Do not "fix" this by appending an edit event in the guard.** It was tried
     and reverted: the guard runs on PreToolUse, so it records an edit that may
     still be denied, and in the Claude path it double-counts on top of
     `tdd_record` (`EDITS: prod 2` for one edit). Six harness tests caught it.
   - Verified during diagnosis: `tdd_record.py` given a proper edit payload in a
     real repository records correctly, and the bridge records correctly when
     handed an edit `execute.after` event. Only the delivery is missing, so the
     fix is a delivery fix.
2. **Green runs were recorded as `unknown` under OpenCode.** `_tdd.outcome`
   returned `pass` only when `returnCode == 0`, and OpenCode's shell result
   carries no exit code (`result.output.exit` absent; `tests/fixtures/opencode/
   shell-after-none.json` shows the honest shape). So no red/green pair could
   ever close. Fixed: when the code is `None`, trust the runner's own pass
   marker, exactly as the piped branch already did. A failure marker or a broken
   run is ruled out earlier in the same function, so a red run cannot turn green.
3. **`team-impact` and `tdd-log` are not npm packages.** Lanes were told to run
   `team-impact <base>`. `npx team-impact` fails with npm E404 and **exit 1**;
   the real binary reports `IMPACT: no test selected` and **exit 4**. Both were
   read as "no test selected", so a missing tool looked like a valid empty
   result. The real binaries are in
   `agentic-skills/claude/bin/` (also symlinked into `PATH` by the plugin's
   `ctx.shell.hook("create.before")`, which only applies to shells that already
   carry `env`). Briefs must name the full path until the shim covers bare calls.

Still open: the plugin's `PLUGIN_ROOT` resolves to the working tree
(`agentic-skills/claude`), not the `.claude/plugins/cache` copy, so a fix applied
to the cache has no effect. Confirm the path before editing, and re-check the live
file after switching branches — a `git switch` in that repo reverts a hot edit.

## 2026-12-08 — Node 25 comes first on PATH, cucumber-js refuses it, and the hook does not record `mise exec` runs (observed on #131)

The default `node` on the lane's PATH is mise's Node 25.9.0
(`~/.local/share/mise/installs/node/25/bin` comes before the shims), and
`@cucumber/cucumber` 13.3.0 accepts only `22 || 24 || >=26`. On Node 25, `npx
cucumber-js` exits 1 before it loads a single feature, and a plain `npx vitest
run` is red only because `features/support/bdd-runner.test.ts` spawns `npm run
bdd`. The runs that do pass, `mise exec node@24 -- npx vitest run` and `mise exec
node@24 -- npx cucumber-js`, never reach the TDD log: the run hook does not
recognise a command that starts with `mise exec`. So the red of the plain run
stayed unpaired and the stop gate refused the lane (`tdd-log: unpaired red
runs`). Workaround in use on #131: a literal PATH prefix the hook does record,
`PATH=<mise node 24 bin>:/usr/bin:/bin npx vitest run`. Fix: pin the repo's
Node (a `.mise.toml` or `.node-version` to 24, matching `engines` and
cucumber-js), or have the run hook read the command after a `mise exec <tool>
--` prefix as it reads a leading assignment.

## 2026-12-08 — the TDD hook records vitest runs but not cucumber-js runs (observed on #175)

The agentic-team TDD hook records `vitest` runs and not `cucumber-js` runs. So a
BDD red is reported by the lane in `RED_EVIDENCE` and never reaches the log, and
at the gate `report-lint` fails on a fix backed by cucumber-js alone and on a
doc-only fix. The user ruled to accept this on S6 of #175. Separately,
`team-impact` and `team-mutate` exit 4 (unsupported) on this repo, so lanes run
StrykerJS (`npm run mutation`) by hand. Fix: have the run hook recognise
`cucumber-js` (and `npm run bdd`) as a test run, let a doc-only fix name its
check, and teach `team-impact` / `team-mutate` the vitest and Stryker setup.

## 2026-12-08 — the daemon's response writer duplicates the capture append chain (observed on #177, #179)

`daemon/src/answer/append-response.ts` copies about 40 lines of `capture/shared`'s
confined append, because the daemon may not import capture
(`answer-delivery.md:34`, `:54`), and both copies are held to the 100% mutation
bar. Fix: move the confined append into one host-neutral package that both may
import (not `core`, which takes no Node API), then delete the daemon copy.

## 2026-12-09 — TDD log and gate gaps seen on T5 of #179 (#197)

Observed on the T5 lane of story #179 (daemon wake safety). The user ruled each
point below on the day; none is filed as an issue.

- **`loosen-red` freeze has no sanctioned waiver path.** A behaviour change
  decided by the user (fail closed on a missing or null `pendingPermissions`)
  turned four old `wake.test.ts` tests red; the guard then refused every edit of
  an existing test line in every file (9 refusals, `SHORTCUTS_REFUSED: loosen-red
  x9`) and the lane ended `blocked`. The user's waiver in a message did not
  change the guard's state; only `tdd-mode off` did, and the waiver itself is
  not recorded in the log. Fix: a recorded, scoped waiver (file, test names,
  reason) the guard honours without turning the whole guard off.
- **F2, edit outside the waiver.** The "does not retry after..." test in
  `daemon/src/answer/answer-request.test.ts` got `refresh: async () => idleRead`,
  because `AnswerAgents.ref()` gained `refresh()` and the test builds its own
  `ref`. Mechanical, assertions unchanged; accepted by the user.
- **F3 and F6, tests edited after the red run.** Two unit tests ("never settles"
  and "sends to the agent the list names") were edited after their red run and
  the production edit with no run between (log lines 51-53), and the log records
  one more edit naming the same three tests after the second red run (line 88).
  The final text of each still discriminates; the log cannot say which lines
  changed. Accepted by the user; no clean red-first record.
- **The TDD hook records neither cucumber nor direct vitest runs in some
  forms,** so BDD red evidence is the lane's word and scenarios show no
  red-first record (hand mutations went through vitest). Same family as the
  #175 entry above.
- **`team-impact` is unsupported for this TypeScript repo** (exit 4, `no test
  selected`), so `LAST_IMPACTED_RUN` is `nothing` and lanes run vitest and
  StrykerJS by hand.
- **Host Node 25 vs cucumber Node 24.** The unscoped `npx vitest run` is red under
  the host's Node 25 (five cucumber-runner tests need Node 22, 24 or 26+) and
  green under Node 24; the gate's unpaired red came from that. Pin the repo's
  Node (see the earlier entry).
- **`cucumber.js` writes no report file,** so QA cannot read a Gherkin report
  from the worktree; the tower runs `--format summary:<path>` by hand, and that
  format prints totals only, not scenario names.
- **Lane worktrees start without `node_modules`;** a symlink breaks workspace
  resolution, so each lane runs `npm ci` itself.
- **`team-close` reports `GAMING: incomplete (0, 6 not scanned)`:** the six paths
  are `node_modules/@agent-flow/*` directory symlinks, none in the diff. Fix:
  have the scan skip symlinked workspace links.

## 2026-12-09 — lane and guard friction seen on T3 daemon half of #179 (#195)

Observed on the T3 daemon half (malformed answers). The user ruled each point on
the day; none is filed as an issue.

- **A hand-applied deletion is absent from the TDD log.** The user's decision
  (LF and CR refused anywhere) made the test `keeps a multi-line answer on one
  line` obsolete. The guard refuses deleting a test (`fewer-tests`) even when it
  is obsolete, and the `tdd-mode off` switch did not reach the lane worktree
  (nor the lane's earlier replacements). The user made the deletion by hand and
  the orchestrator copied that one hunk into the lane worktree with `git apply`,
  so the lane's log and the diff differ by that 5-line deletion. Fix: a recorded
  deletion waiver (test name, reason) the guard honours, logged with the edit.
- **`tdd-mode` is keyed per worktree path,** and lane worktrees are created
  under the main checkout's `.claude/worktrees/`; the switch set for the story
  tree or an earlier lane does not cover a new lane. Same family as the `loosen-red`
  entry above.
- **A `dev-mid` lane cannot take over another lane's worktree.** The agent type
  always starts in its own isolated worktree and its writes are limited to it,
  so an unreachable lane's uncommitted work cannot be continued in place; a lane
  that ends with no change has its worktree removed. Fix: let the orchestrator
  start a lane in a named existing worktree, or hand over a patch.
- **The Edit tool cannot match invisible characters.** U+2028 and U+2029 written
  as literal characters in `answer-request.test.ts` (rows near lines 467-468)
  cannot be rewritten as ` ` / ` ` escapes by a lane (QA F2, minor,
  left as is). Fix: write such rows as escapes the first time.

## 2026-12-09 — gate violation from a refactor after broken `team-impact --file` runs (observed on T4 of #179, #196)

On the T4 daemon-half lane the gate reported `VIOLATIONS: 1` (`tdd-log: green
after production edits made without a red run`) and `team-close` printed
`VERDICT: skipped`. The cause: after a green run the lane ran
`team-impact --file` on two test files; the tool exits 2 ("loop run not
supported yet for this file"), the hook records those runs as `broken`, and the
next production edit, a behaviour-neutral refactor that removed one equivalent
Stryker survivor, then reads as a production edit made after a non-pass run.
QA judged it a false positive; the user waived it and the commit notes it. The
violation cannot be removed from the append-only log. Fix: record a tool exit 2
("not supported") as `unsupported`, not `broken`, so it does not become the last
run state; let a refactor-on-green name its check. Also seen: the lane's
`.jsonl.report.txt` can be stale (written before the last fix round), the
cucumber reds of S14 and S15 are not in the log (same family as the earlier
cucumber entry), and a `new-file-on-green` deny fires on a scratch probe outside
the repo.

## 2026-12-10 — Stryker cannot mutate `daemon/src/snapshot/ci-status.ts` with the repo config (observed on #225)

`npx stryker run --mutate daemon/src/snapshot/ci-status.ts` (or any file whose
related tests include `ci-status.test.ts`, such as `git-changes.ts`) stops in the
initial test run: the `resolveGh` tests call `process.chdir()`, which vitest
refuses in the worker threads Stryker uses by default. The lane ran Stryker with
a temporary copy of `stryker.config.json` that adds `"vitest": {"pool": "forks"}`,
which changes the runner only, not the mutants or the thresholds. Fix: add that
setting to `stryker.config.json`.

## 2026-12-11 — `semgrep-core` died with `-11` because of an unlimited stack hard limit (FIXED on this host)

`semgrep` 1.188.0 (pipx) segfaulted on every run: `--validate`, a one-rule scan
of a single 12-byte file, `-j 1 --max-memory 512`, and a `generic` regex rule all
died with `semgrep-core exited with -11`. `team-sast` turned that into
`SAST: BLOCKED sast: semgrep failed (exit 2)`, a blocker on every security lane.

Root cause, from `coredumpctl info` plus a core dump read with gdb: nothing to
do with the rules or the target. `semgrep/core_runner.py` runs the core under a
`preexec_fn` that raises its **soft** stack limit to `hard_limit / 3`. This
host's hard limit is `RLIM_INFINITY`, so the soft limit became ~3e18 bytes and
OCaml's `Domain.spawn` could not create a domain backup thread —
`Sys_error("failed to create domain backup thread: Resource temporarily
unavailable")` — and the runtime then crashed while formatting that exception
(`camlStdlib__Domain.do_at_exit` -> `maybe_grow`). 1.95.0 and 1.150.0 crash the
same way: it is the limit, not the version.

Fix in use: `/home/ateixeira/.local/bin/semgrep` is a two-line launcher that
does `ulimit -Hs 8192` before exec'ing the pipx console script, so the core gets
a finite hard limit and semgrep raises the soft limit to a sane 5 MB.
`pipx upgrade semgrep` replaces that launcher with its symlink — re-create it
after an upgrade. The durable fix is a finite `DefaultLimitSTACK` for the user
session (`~/.config/systemd/user/user@.service.d/limits.conf`), or a semgrep fix
that does not divide an infinite hard limit.

With the launcher in place `.semgrep.yml` (`rules: []` today) is committed,
`team-sast` reports `SAST: none` and `team-config check` reports
`CONFIG: nothing missing`.

Secrets scanning is independent: `.gitleaks.toml` (`[extend] useDefault = true`)
is in place and `team-lint` reports `LINT secrets: none` on a clean diff.

## 2026-12-12 — `team-impact` selects no test for TypeScript changes and the gaming scan skips `.ts` files (observed on #231, qa-F6)

On the S17 lane (#231) the gate printed `IMPACT: no test selected` for a diff
made of TypeScript files, and the gaming scan does not read `.ts` files, so
neither check says anything about a TypeScript lane. Such a lane is gated on its
own runs (`npm test`, `npm run bdd`, `npm run typecheck`) and on the CI runs of
the PR. Same family as the `team-impact` entries above. Fix: teach `team-impact`
the vitest layout of this repo and have the gaming scan read `.ts` and `.tsx`.

## 2026-12-12 — `biome.json` downgrades three lint rules to warnings and lint is not run in CI (observed on #231, qa-F8)

`biome.json` sets `noControlCharactersInRegex`, `useIterableCallbackReturn` and
`noArrayIndexKey` to `warn` because existing code trips them:
`core/src/drift/failure.ts`, `panel/client/display-text.ts`,
`core/test/import-boundary.test.ts`, `features/steps/decision-logging.steps.ts`
and `panel/client/{answer-form,plan-rail,step-detail}.tsx`. `npm run lint` is not
wired into CI, so neither the warnings nor a new error blocks a PR. Fix: clean
those files, restore the three rules to `error`, and add `npm run lint` to the CI
workflow.

## 2026-12-12 — `team-mutate` and `team-impact` do not handle this TypeScript repo, and a worktree's Cucumber run resolves the main checkout's core (observed on #259, qa-F1)

`team-mutate <base>` exits 4 ("UNSUPPORTED") on `core/**/*.ts`: it only handles
Python, Rust, C# and Java, so the lane's required last step cannot run here and
StrykerJS has to be run by hand (`npx stryker run`, `break: 100`).
`team-impact` cannot select a TypeScript file either, so no gate report reaches
qa (no gaming scan, lint or impacted-run evidence). Separately, a worktree has no
`node_modules`: `cucumber-js` there resolves `@agent-flow/*` to the main
checkout's core unless the links are rebuilt by hand. Fix: add a vitest/Stryker
adapter to both tools and a worktree bootstrap that links `@agent-flow/*` to the
worktree.

## 2026-12-24 — `team-mutate` baseline is red because its copy links `@agent-flow/*` to the main clone (observed on #402)

`team-mutate` stops with `BASELINE_RED(vitest package . is not a pass)` before any
mutant. It reproduces on an unchanged base (6a3a4d7) with a comment-only edit in
`capture/opencode/src/step-timing/plugin.ts`: 38 failures, all in the `features`
tests that spawn cucumber.

Cause, in the agentic-team plugin 1.15.0: `_link()` in
`claude/hooks/_mutate_typescript_judge.py` links each `node_modules` entry of the
copy to the primary checkout. `@agent-flow` is one entry, so its workspace links
lead to the primary checkout's sources, not the copy's. In a `plan-less-panel` run,
cucumber loaded 88 workspace files from the main clone and 8 from the copy.
`cucumber.js` swaps `node:child_process` for its double only when the importer is
the copy's own `daemon/src/snapshot/index.ts`; the importer is now the main
clone's file, so the double is never used and the panel stays on "Loading the
plan…". It also means cucumber judges the main clone's workspace code, not the
lane's or the mutant's.

Fix, in the plugin: in `_link()`, make a scope folder (`@x`) a real folder and
link its entries one by one; when an entry is a symlink that resolves inside the
primary checkout and outside `node_modules` (a workspace package), link it to the
same path in the copy. Checked with a patched private copy of the tool: the
baseline passes and the one mutant is killed, on the unchanged base and on the
#402 change. The plugin's own tests were not run.

Not done here: pointing `cucumber.js` at
`import.meta.resolve('@agent-flow/daemon/snapshot')` also turns the unchanged
base green, but cucumber would still judge the main clone's code.

Separately, under heavy machine load (load average near 600) the baseline can
also go red on the 30 s timeout of `capture/claude-code/src/step-timing/hook.test.ts`.
The same run passed alone.
