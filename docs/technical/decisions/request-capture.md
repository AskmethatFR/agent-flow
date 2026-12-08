---
id: "request-capture"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-08"
relations:
  depends-on: ["request-scope-contracts", "agent-rules"]
  related: ["queue-core", "decisions-jsonl-schema", "plan-writer-confinement"]
answers:
  - "How does an agent raise a blocking request, and which fields does it fill itself?"
  - "Who writes requests.jsonl, and what does the writer check before it appends?"
  - "How is a duplicate request id refused when two writers run at the same moment?"
  - "Why can an agent not forge blocking or at, and what happens after the command exits 0?"
  - "Which limits of the request writer are accepted?"
decided_in:
  - "#175"
---

# Request capture: one checked writer, a template the agent cannot forge, no waiting

> **One-liner**: Requests are written only by `agent-flow-request`. The writer attaches the step and checks the frozen schema. It refuses duplicate ids, read from the same open file under `.requests.lock`. The template stamps `blocking: true` and `at` last, and the agent ends its turn without waiting.
> **Links**: [[request-scope-contracts]] (the frozen request line and its id bound), [[agent-rules]] (one runtime-neutral rule, per-runtime shims, the quoted-heredoc template), [[queue-core]] (the reader of what this writer appends), [[plan-writer-confinement]] (the confinement chain the writer shares), [[decisions-jsonl-schema]] (line framing).

## Context

The "To decide" queue ([[queue-core]]) reads `requests.jsonl`, but nothing wrote it. Agents had no rule that tells them to raise a blocker and stop, and a hand-written append would skip the frozen schema, the id uniqueness and the confinement. #175 adds the writer `capture/shared/bin/agent-flow-request.mjs` and the rule `rules/blocking-requests.md`, reached by both runtimes through their shims.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Writer | `agent-flow-request <worktree> <request-json>` is the only writer of `.agent-flow/requests.jsonl`. It stays inside `.agent-flow/`, refuses a symlink, a FIFO or a file over the bound, and appends one line | the same confinement as the decision and plan writers; a rule alone cannot keep a write inside the worktree |
| Contract | The line is checked against the frozen request schema before anything is opened; a refusal prints the per-line error as JSON on stderr, exits 1 and writes nothing | [[request-scope-contracts]] is the one definition of a valid request |
| Step | The writer attaches the step in progress for the request's own role. A named step that is not that step is refused (`is not the step in progress`). A role with no step of its own is refused (`has no step in progress`, field `role`), even when exactly one other step is in progress. The decision writer keeps its fallback to that only step | the agent cannot know the plan state, and a wrong step would file the request under another role's work |
| No step in progress | The request is refused (`no step is in progress`) | the user ruled to keep this: a PM cannot raise a request before a step starts |
| Id uniqueness | The id is checked against the lines read from the same open file that is then appended to, under `.agent-flow/.requests.lock`; a taken id is refused (`must be unique`) | the id is the answer's correlation key; checking and appending under one lock leaves exactly one line when twelve writers race |
| Who fills which field | The agent supplies `id`, `role`, `type`, `text` and `options`. The writer attaches `step`. The template stamps `"blocking":true` and `at` (from `date -u`) after the agent's text. The writer also refuses a request whose `blocking` is not true (`must be true`, field `blocking`); the frozen schema still allows false. `at` stays supplied by the caller | under JSON's last-key-wins rule a forged `blocking` or `at` in the agent's text loses to the stamp, and a caller that bypasses the template still cannot file a non-blocking request |
| Command/data separation | The agent's text enters only through a quoted heredoc with its own sentinel (`AF_REQUEST_EOF_3d8f2a64`), as in [[agent-rules]] | no shell expansion runs on agent text; a sentinel of its own keeps a decision line and a request line from ending each other's heredoc |
| After exit 0 | The rule tells the agent to end its turn: no loop, no sleep, no check for an answer | the answer reaches the agent in a later turn; a polling agent burns tokens and holds the step open |
| Refusal | Exit 1 with the reason as JSON on stderr. On a duplicate id the agent picks another id and retries once. With no step in progress it does not invent a step | the rule keeps a failed write from becoming a loop |
| Id convention | `<role-id>-<n>`, with the role ids of the table in the decision-logging rule | ids stay readable in the panel and distinct across roles |
| Runtimes | The rule is one file under `rules/`. `rules/claude-code/CLAUDE.md` imports it and `rules/opencode/opencode.json` lists it. The BDD (`request-capture/S11`) fills the rule's own template under `sh` and `bash` in both runtimes | one source, no drift; the same worktree resolution as the decision command |

### Considered and rejected

| Option | Why rejected |
|---|---|
| The agent writes `blocking` and `at` itself | a model can forge or omit them; the stamp comes last so it always wins |
| The agent supplies `step` | the writer already knows it from the plan; a wrong value would be refused anyway |
| A wait for the answer inside the command or the rule | polling holds the agent and the step open; the answer is a later turn |
| Check the id against a separate read, then append | two writers could both see the id free |
| Allow a request with no step in progress | the user ruled against it; the queue groups a request by its step |

## Consequences / Constraints

- **MUST**: a request reaches `requests.jsonl` only through `agent-flow-request`. No rule tells an agent to write the file any other way.
- **MUST NOT**: a rule tells an agent to set `step`, `blocking` or `at`, or to poll for an answer.
- **MUST**: the rule's template stamps `"blocking":true` and `at` after the agent's text.
- **Known limits, accepted**:
  - Request lines are not escaped for U+2028, U+2029 or U+0085, unlike decision lines. A surface that splits text on those characters could show a line in two parts.
  - `contract-check` reports `.requests.lock` as an unknown file while a write holds it, as it already does for `.plan.lock`.
  - A writer blocked by another may wait up to the 5 s default lock wait before it refuses as busy.
  - A request is refused when no step is in progress, so a PM cannot raise a request before a step starts.
  - bash 3.2 (the macOS `/bin/sh`) is not supported. A here-doc inside `$(...)` with an unbalanced `)` in the agent's text may misparse there. The rule names bash 4 or later, or zsh.
- **Out of scope**: the answer path (`responses.jsonl`), the wake of a blocked agent, and the panel queue (#178).

## Open questions / Gaps

- [ ] A live run of the template under zsh and bash 3.2 has not been made, as for the decision template ([[agent-rules]]).
- [ ] On the host that runs the BDD, `/bin/sh` is bash, so S11's `sh` run is bash in POSIX mode. dash is unverified.
