---
id: "answer-request"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["answer-delivery", "snapshot-rpc"]
  related: ["paseo-api-version", "paseo-messaging", "queue-snapshot"]
answers:
  - "How does the panel send an answer, and what does the answer RPC check?"
  - "What does the reply say, and what does the panel show for it?"
  - "May an id be answered twice?"
decided_in:
  - "#179"
---

# Answer request: the panel's answer RPC and form

> **One-liner**: the panel sends `{ workspaceId, requestId, answer }` through the `answer-request` RPC exactly as typed; the daemon's `createAnswerRequest` owns every rule on the answer and replies `answered` with `delivered`, or `refused` with a reason, both as values.
> **Links**: [[answer-delivery]] (writer, wake, input caps), [[snapshot-rpc]] (workspaceId addressing, refusals as values), [[paseo-api-version]] (RPC input rule).

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Wire | `panel/shared/answer-rpc.ts`: name `answer-request`; input `z.strictObject({ workspaceId (1-256), requestId: string, answer: string })`; reply `{kind:'answered', delivered} \| {kind:'refused', reason}` with the reasons `unknown-worktree`, `invalid-answer`, `cannot-write`, `already-answered` | the same addressing and value refusals as [[snapshot-rpc]] |
| Who checks the answer | the daemon only (`daemon/src/answer/answer-request.ts`); the RPC input types the call and bounds `workspaceId`, nothing more | the SDK parses the input on the client before the call (`@getpaseo/plugin` `callPluginRpc`): a bound there would turn a malformed answer into an opaque client error, not the `invalid-answer` value the panel can explain |
| Answer bound | 65 536 characters (UTF-16 units); a line feed or carriage return anywhere, or no visible character, is refused; a valid answer is never trimmed | user ruling on #179 |
| One answer per id | a second answer for an id that already has a valid line in `responses.jsonl` is refused `already-answered` | supersedes "duplicate answers are saved without refusal" in [[answer-delivery]] |
| Wake | started after the answer is saved and never awaited; `delivered` says a send was handed to the host, not that the agent read it | a send the host never settles must not hold the reply |
| Panel | one answer field and a Send button under each request of the To decide queue; the field is sent as typed; `answered` and `delivered` shows "Answer sent.", `answered` and not delivered shows "Answer saved. The agent was not woken." | the panel displays the reply, it computes nothing |
| Panel resend | a second press on Send while the first send waits for its reply, or once it is `answered`, never reaches the daemon; a refused or unreachable send leaves Send usable for a retry; `already-answered` shows "This request has already been answered." | one tap, one call; the daemon's `already-answered` still covers a request answered elsewhere |
| Wiring | `panel/server/answer.ts` hands `context.paseo.workspaces` and `context.paseo.agents` to `answerRequest` (`daemon/src/answer/index.ts`, clock `new Date()`) | the Paseo coupling stays in `panel/server` |

## Consequences / Constraints

- **MUST**: a reply change is additive (a new `kind` or `reason`), as for [[snapshot-rpc]].
- **MUST NOT**: check or reshape the answer in the panel or the RPC input.
- **Out of scope**: options (#194), refusal messages in the panel (#195).
