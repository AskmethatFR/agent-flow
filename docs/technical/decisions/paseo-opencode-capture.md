---
id: "paseo-opencode-capture"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-24"
relations:
  depends-on: ["plan-writer-confinement", "host-adapter-boundary", "capture-events"]
  related: ["real-issue-run"]
answers:
  - "Which worktree does the OpenCode step-timing plugin write to when Paseo launches the agent?"
  - "What does a Paseo-launched OpenCode agent have to be told for its todos to reach the panel?"
decided_in:
  - "#399"
  - "#402"
---

# Paseo OpenCode todo capture: the host's location first, the environment as fallback, passive only

> **One-liner**: The step-timing plugin writes to the plugin context's `location.directory` when it is an absolute path, else to `AGENT_FLOW_WORKTREE`, and adds nothing the agent can see.
> **Links**: [[plan-writer-confinement]] (the writer every capture goes through), [[capture-events]] (the OpenCode todo events), [[host-adapter-boundary]].

## Context

A Paseo-launched agent gets no per-launch export of `AGENT_FLOW_WORKTREE`, so an environment-only plugin stays inert. Both the location and the `todowrite` payload are untrusted.

## Decision / Specification

| Case | Behaviour |
|---|---|
| `location.directory` is an absolute string | it wins over the environment; a todo is captured only if `<directory>/.agent-flow/` already exists (the writer then requires its `plan.json`), otherwise nothing is created |
| `location.directory` missing, not a string, empty or relative | `AGENT_FLOW_WORKTREE` is used as before |
| neither is usable | no hook is registered |

The plugin registers `execute.after` only: no `session.hook` (rule R9), no instruction, rule shim or plan-seed request. The panel reads the result on its two-second snapshot poll. The write itself stays the confined batch writer.

The folder check exists because the host location is any folder a session runs in, and the writer creates a missing `.agent-flow/` before refusing.

### Evidence, and what has none

| Claim | Evidence in this repo |
|---|---|
| OpenCode v2 plugins use `ctx.tool.hook("execute.after", cb)` | `docs/technical/capture/events.md:37`, `spikes/capture/opencode/.opencode/plugins/agent-flow-capture.js` |
| A location has the shape `{"directory": "<path>"}` | only in the `session.created` bus event, `spikes/capture/opencode/samples/events.jsonl:52` (OpenCode 2.1.4, not launched by Paseo) |
| The plugin setup context has `location.directory` | **none** |
| Paseo's OpenCode loads this plugin | **none**; `docs/technical/capture/real-issue-run.md:128` says the `.opencode/plugins/` re-export has not been loaded by a live OpenCode |

No live check was run for this decision. The scenarios drive the plugin with a test context.

### Considered and rejected

| Option | Why rejected |
|---|---|
| Environment only | needs a per-launch export Paseo does not make |
| Drop the environment variable | breaks the existing launch procedure (`real-issue-run`) |
| Ask the agent to seed or name the plan | capture is passive |

## Consequences / Constraints

- **MUST**: a host-supplied location never creates a file or folder where no plan exists.
- **MUST NOT**: add a session hook or any agent-facing context from `capture/opencode`.
- **Out of scope**: plan creation, installing the plugin into Paseo's OpenCode.

## Open questions / Gaps

- [ ] A live Paseo run must confirm the plugin is loaded and that its setup context carries `location.directory`; if it does not, capture works only with the environment variable.
- [ ] A session whose location is a subdirectory of the worktree captures nothing.
- [ ] A todo moved from `pending` straight to `completed` is not recorded as done: the lifecycle refuses to finish a step that never started.
