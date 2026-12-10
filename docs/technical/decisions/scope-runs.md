---
id: "scope-runs"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["drift-detection", "scope-origin", "verified-facts"]
  related: ["drift-approval", "request-scope-contracts"]
answers:
  - "Where and in which format is each scope writer run recorded?"
  - "How does the host-observed invoker reach the writer run?"
  - "Which target ref does a run record while no pull request exists?"
  - "What is the issue binding's format?"
decided_in:
  - "#224"
---

# Scope runs: each writer run recorded in host state, with the invoker the hook marked

> **One-liner**: when the Claude Code hook allows a writer run, it writes the invoker it observed (`pm` or `main`) to `scope-invoker` in the worktree's host state folder. `agent-flow-scope` consumes that mark and appends one line to `scope-runs.jsonl` in the same folder: `{"at","invoker","base","target","scope"}`. Only then does it replace `scope.json`. The first run's base is kept by every later run. The target is `origin/<PR base>`, or `origin/<default branch>` while no pull request exists.
> **Links**: [[drift-detection]] (section 1 rows 3 and 3a, section 4 row S8, section 5 "Host-state formats", section 6, rulings R-A and R-E), [[scope-origin]] (the confined writer, the binding), [[verified-facts]] (S17, the host state folder). Scenarios: `features/phase-5/scope-writer.feature` S5, S8, S9, S10.

## Context

The detector (S11) reads the scope from a record that the implementing roles cannot write, and diffs from `merge-base(HEAD, recorded target ref)` while the recorded base is an ancestor of HEAD (R-A, R-E). The writer runs through Bash, so the run itself has no hook payload. Only the hook sees the agent type. Per the ruling on #223, the hook hands the invoker over through a host-state mark keyed by the worktree, with no PreToolUse command rewrite, so permission behaviour is unchanged. Host-state formats are not frozen (design section 5), so this record names them.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Folder | `<real home>/.local/state/agent-flow/worktrees/<sha256 of the worktree realpath>/`, made by `hostStateFolder`: each folder of the chain is created with mode 0700 and must be a real directory, not a link | the folder of the binding and of `scope-runs.jsonl`; outside the worktree, readable by the owner only |
| Invoker mark | `scope-invoker`, text `pm` or `main` with no line feed, mode 0600, replaced atomically. The PreToolUse Bash hook writes it when `scopeDecisionOf` lets a command that names the writer run and names its invoker: `pm` for an agent type `isPmRole` accepts (`pm` or `agentic-team:pm`, ruling G2), `main` for an event with neither `agent_type` nor `agent_id`. The key is the realpath of `CLAUDE_PROJECT_DIR`, the session's worktree | the host observes the role; the agent never names it |
| Mark use | the writer reads the mark, then removes it before any other read, whatever the run's outcome: one mark, one run. No mark gives `scope-invoker` "is missing"; a mark that cannot be removed gives "cannot be removed"; a mark whose mtime is more than 30 seconds before the run's clock, or more than 2 seconds after it, gives "is stale"; any other text gives "is not an invoker". Nothing is read or written after these refusals | a mark never serves a second run, nor a run long after the call that made it; a run the host did not observe records nothing |
| Run record | `scope-runs.jsonl`, one JSON line per accepted run, appended through `appendLine` (no link, FIFO or hard link; capped at `MAX_TEXT_LENGTH`; created with mode 0600): `at` (ISO 8601 time of the run), `invoker` (`pm` or `main`), `base` (full object name, 40 or 64 lowercase hex), `target` (`origin/<branch>`), `scope` (the exact text written to `scope.json`) | the detector reads the scope from here; `scope.json` is only checked for tampering against `scope` |
| Recorded base | the first run records `git rev-parse --verify HEAD` of the worktree (a failed or malformed read refuses with `HEAD` "cannot be read"); every later run copies the `base` of the first line. A first line that is not a JSON object with such a `base` refuses the run with `scope-runs.jsonl` "holds a line that is not a scope run", and nothing is written | R-A: an ancestry anchor that later runs never move; each line is complete, so the last line alone gives the current base and target |
| Target ref | `origin/` plus the base branch of the worktree's pull request (`gh pr view --json baseRefName`). Only when that read fails or names no branch (no text, or an empty one), `origin/` plus the repository's default branch (`gh repo view --json defaultBranchRef`); when that read fails too, the run is refused with `target ref` "cannot be read". A name either read gives must pass a filter, `^(?!.*\.\.)(?!.*\.lock$)\w[\w./-]*(?<!\/)$`: letters, digits, `_ . / -`, starting with a letter, digit or `_`, with no `..`, no trailing `/` and no `.lock` ending. The filter is not git's ref-name validation (it lets through names git refuses, such as `a/.b`); a name it refuses is never replaced by the default branch, the run is refused with `target ref` "names a branch the filter refuses" | R-E: the remote-tracking ref, never the local `main`; each run records the target as it is then |
| Order | mark, binding, issue, Touches, scope validation, target, recorded base (HEAD is read on the first run only), append the run, replace `scope.json` | `scope.json` never holds a scope that no run recorded; a failed append leaves `scope.json` as it was |
| Issue binding | `issue-binding`, the issue number as decimal text with no line feed (at most nine digits, no leading zero), mode 0600, created once by `agent-flow-plan` and never replaced ([[scope-origin]]) | recorded here as a host-state format, unchanged by #224 |

### Fork: where the base branch name comes from while no pull request exists

The design names the target as `origin/<PR base>` but not its source before the PR is opened. The writer usually runs at refine time, before any PR exists.

Chosen: ask gh for the pull request's base, and fall back to the repository's default branch, which is the base gh and GitHub give a new pull request. These are two fixed-argument gh calls with no variable argument, in the same pattern as the issue read.

Rejected:
- **Always the default branch**: one gh call, but wrong for a stacked branch whose PR targets another branch, which this repository uses.
- **`origin/HEAD` or the branch's upstream from git**: the design (section 6, git row) keeps the target ref out of git config. `origin/HEAD` is often unset in a worktree.
- **An argument to the writer, or a field the operator adds to the binding**: an argument is agent-supplied, which ruling Q6 forbids. A binding field changes `agent-flow-plan` and its command line.
- **Refuse until a PR exists**: blocks the refine-time run the scope exists for.
- **`gh pr list --head <branch>`**: tells "no PR" apart cleanly, but puts the branch name into gh's arguments as a second variable argument.

## Consequences

- Claude Code only, by ruling on #224: OpenCode writes no mark, so a writer run through OpenCode is refused ("is missing") even when its rule guard allows it. A terminal run outside any observed session is refused too.
- The mark is keyed by the session's project folder. A writer run on another worktree than the session's finds no mark and is refused.
- The hook marks any allowed Bash command whose text names `agent-flow-scope`, a grep of it included, and it marks at PreToolUse, before the user may deny the call. Such a mark is not consumed by the call that made it; it expires 30 seconds after it was made ("is stale"). A writer run within those 30 seconds from another session still records it: a pm session and the main session in one worktree share one mark, the last one written.
- A permission prompt answered more than 30 seconds after the hook ran leaves a stale mark: the run is refused and the call is repeated.
- The hook ignores the result of `markInvoker`: a mark that cannot be written is not reported at the hook (exit 0, nothing on stderr), and the writer run then refuses with `scope-invoker` "is missing".
- Scenario S9's last step ("the diff origin is computed from the merge-base with the recorded target ref") checks only that the recorded target ref resolves in git and that its merge-base with HEAD differs from the recorded base; the detector computes the diff origin in S11.
- Two runs that start at the same time may both read "no run yet" and record their own base (`shortcut:` comment in `scope-write.ts`). Runs are rare and made by one role.
- A pull request read that fails for another reason than "no pull request" also falls back to the default branch. gh's stderr reaches the operator's terminal, so "no pull requests found" can show beside "written".
- The detector (S11) validates each line again before it trusts it. The writer validates only what it reads back, the first line's base.
- Slot reuse is documented only; the rebind policy belongs to #208. `scope-runs.jsonl` is keyed by the worktree realpath, like `issue-binding`, and outlives the issue: a reused slot needs `scope-runs.jsonl` deleted together with `issue-binding` before the next issue. Otherwise the next issue's first run inherits the old base, and the record only grows until it reaches `MAX_TEXT_LENGTH`, after which every run is refused.
- The OpenCode rule guard reads the session bus's `session.created` events (`data.sessionID`, `data.agent`, `data.parentID`, OC:52) in the shape its tests give it; that shape has not been checked against a raw line from a live OpenCode session, so the guard's decisions are unverified against live OpenCode.
