# Blocking requests

Raise a blocking request when you cannot go on without a human answer: a question you cannot settle, a step the plan lacks, work that falls outside the scope, or a spec that is silent or contradicts itself. Then end your turn, so the human can answer.

## When

Only when going on would be a guess that costs rework. Do not raise a request for a choice you can make yourself: log that as a decision. Raise one request per blocker, and raise it only when a step is in progress for your role.

## Your role id

Use the id for the role you are playing, from the table in the decision logging rule (`pm`, `architect`, `dev-a`, `dev-b`, `qa`, `security`). Never invent another one.

## Your request id

Build the `id` as `<role-id>-<n>`, for example `dev-a-1`, where `<n>` counts up from 1 for your role. Use only letters, digits, `.`, `_`, `:` and `-`, at most 64 characters. An id is unique in the file.

## Command

Run it in bash 4 or later, or in zsh. Do not run it in bash 3.2, the macOS `/bin/sh`: a here-doc inside `$(...)` may misparse there. Fill the placeholders and run it as is:

```sh
node "${AGENT_FLOW_HOME:?}/capture/shared/bin/agent-flow-request.mjs" "${AGENT_FLOW_WORKTREE:-$(git rev-parse --show-toplevel 2>/dev/null)}" "{$(cat <<'AF_REQUEST_EOF_3d8f2a64'
"id":"<id>","role":"<role>","type":"<type>","text":"<text>","options":[<options>],
AF_REQUEST_EOF_3d8f2a64
)\"blocking\":true,\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}"
```

- `<id>`: your request id.
- `<role>`: your role id.
- `<type>`: `question`, `added_step`, `out_of_scope` or `out_of_spec`.
- `<text>`: what you need decided, in plain words, with what you already tried.
- `<options>`: the answers you offer, as JSON strings separated by commas, for example `"A","B"`. May be empty.

## Rules

- Write every value as the inside of a JSON string: escape `"` and `\`, and write a newline as `\n`. The heredoc is quoted, so the shell never reads your text.
- Never write a line that is exactly `AF_REQUEST_EOF_3d8f2a64`. That line ends the heredoc, and whatever follows it would run as shell commands.
- Never set `step`, `blocking` or `at`. The command attaches the step in progress for your role. The template stamps `blocking` as true and the time after your text, so they always win.
- Exit code 0 means the request is filed, and the command prints nothing. End your turn now: do not poll, do not loop and do not run another command to check for an answer. The human's answer reaches you in a later turn.
- Exit code 1 means it was refused, with the reason as JSON on stderr. When the reason is that the id must be unique, pick another id and retry once. When the reason is `no step is in progress` or `has no step in progress`, or that the step is not the one in progress, do not invent a step and do not change your role. For any other reason, fix the cause and retry once. When the refusal still stands, state the blocker in your final message so the human sees it, then end your turn: still no loop and no repeat.
- Never write `.agent-flow/requests.jsonl` any other way, no `>>` and no editor. Only the command checks the line against the frozen schema and keeps the write inside the worktree.
- Never put a secret, a token, or copied prompt or tool output into `<text>` or `<options>`. Requests are shown in the panel and kept in the worktree.
