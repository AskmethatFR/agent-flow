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
| Who checks the answer | the panel refuses to send a blank answer (#403); the daemon (`daemon/src/answer/answer-request.ts`) still owns every other rule; the RPC input types the call and bounds `workspaceId`, nothing more | the SDK parses the input on the client before the call (`@getpaseo/plugin` `callPluginRpc`): a bound there would turn a malformed answer into an opaque client error, not the `invalid-answer` value the panel can explain |
| Answer bound | 65 536 characters (UTF-16 units); a line feed or carriage return anywhere, or no visible character, is refused; a valid answer is never trimmed | user ruling on #179 |
| One answer per id | a second answer for an id that already has a valid line in `responses.jsonl` is refused `already-answered` | supersedes "duplicate answers are saved without refusal" in [[answer-delivery]] |
| Wake | started after the answer is saved and never awaited; `delivered` says a send was handed to the host, not that the agent read it | a send the host never settles must not hold the reply |
| Panel | one answer field (`accessibilityLabel` "Answer to <request text>") and a Send button (`accessibilityRole` button) under each request of the To decide queue; a blank field is not sent (#403), any other field is sent as typed and the daemon owns every other rule; a tap on an offered option fills the field: the option is shown sanitised through `toDisplayText` and sent raw; `answered` and `delivered` shows "Answer sent.", `answered` and not delivered shows "Answer saved. The agent was not woken." | the panel displays the reply, it computes nothing |
| Panel refusals | `REFUSALS` in `panel/client/answer-form.tsx` maps each reason to one fixed message: `invalid-answer` "The answer must be one line of text, at most 65536 characters.", `unknown-worktree` "Agent Flow cannot read this workspace.", `cannot-write` "The answer could not be saved. Try again later.", `already-answered` "This request has already been answered."; a send that gets no answer shows "The Agent Flow server did not answer. Try again."; a refused or unreachable answer stays in its field | texts verbatim from #179 |
| Panel resend | a second press on Send while the first send waits for its reply, or once it is `answered`, never reaches the daemon, two presses in the same tick included (the guard is a ref, not render state); a refused or unreachable send leaves Send usable for a retry | one tap, one call; the daemon's `already-answered` still covers a request answered elsewhere |
| Panel drafts | the drafts, the replies and the send guard are held by `useAnswers` above the poll states, keyed by request id, and reset when `workspaceId` changes (the panel body is keyed by workspace); a refused poll shows its notice alone, as does an unreachable one with no snapshot on screen; an unreachable poll after a snapshot keeps that snapshot, with the selected step and opened plan, under the "Retrying" notice; after a notice the next good poll shows the drafts, the guard and any reply that came back meanwhile | a failed poll must not lose a typed answer or reopen Send (dev-lead F1) |
| Panel last answer | the reply of the last send that came back `answered` is kept until the next press on Send (any request) or a workspace change; while its request is listed the reply shows under it, once the request has left the queue it shows after the rows as "Last answer to: <request text>" then the reply message; no timer | the request leaves the queue on the next 2 s poll, and "Answer saved. The agent was not woken." must not vanish with it (user ruling, dev-lead F2) |
| Wiring | `panel/server/answer.ts` hands `context.paseo.workspaces` and `context.paseo.agents` to `answerRequest` (`daemon/src/answer/index.ts`, clock `new Date()`) | the Paseo coupling stays in `panel/server` |

## Consequences / Constraints

- **MUST**: a reply change is additive (a new `kind` or `reason`), as for [[snapshot-rpc]].
- **MUST NOT**: reshape the answer in the panel or the RPC input, or check it there beyond the panel's blank-answer refusal; the daemon owns every other rule.
