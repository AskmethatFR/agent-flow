---
id: "answer-delivery"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-08"
relations:
  depends-on: ["request-scope-contracts", "snapshot-rpc", "queue-core"]
  related: ["paseo-messaging", "paseo-agent-state", "host-adapter-boundary", "request-capture"]
answers:
  - "Who writes a human answer to responses.jsonl, and before what?"
  - "What does the daemon send to wake the agent, and what does the message never hold?"
  - "Which agent is woken when several work on one worktree?"
  - "What happens when the wake cannot be built or the send fails?"
  - "Why does the daemon not reuse the capture writer?"
  - "May an id be answered twice, and who records who answered?"
decided_in:
  - "#177"
---

# Answer delivery: daemon-confined response writer, wake after write

> **One-liner**: `createAnswerRequest` appends the human answer to `responses.jsonl` through a daemon-local confined writer, then, only if the append succeeded, sends one content-free steer wake built by core's `wakeOf`; any wake failure leaves the floor, the answer in the file.
> **Links**: [[request-scope-contracts]] (the frozen answer line), [[paseo-messaging]] (the wake template and its rules), [[paseo-agent-state]] (agent fields, worktree match), [[snapshot-rpc]] (reader chain, daemon confinement), [[queue-core]] (what an answer settles).

## Context

A blocked agent writes its request and ends its turn ([[request-capture]]). The human answers in the panel; the answer must reach `responses.jsonl` (the floor, the source of truth) and the idle agent must be told to read it ([[paseo-messaging]] § How a blocked agent waits).

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Writer | a daemon-local append chain (`daemon/src/answer/append-response.ts`): folder real and at its own real path, `O_NOFOLLOW`, one hard link, a regular file, device and inode equal to the path's, size bound `MAX_TEXT_LENGTH`; no lock | the daemon is the only writer of `responses.jsonl`, so there is no create race to lock |
| Order | schema check, workspace lookup, real path, append, then wake | no wake before the answer is saved; no path before the schema check |
| Answer line | `{ id, at, answer }`, `at` from the daemon clock, checked by `validateResponses` before anything is opened | the frozen contract is the gate |
| Recipient | the first entry of `agents.list` (updated_at desc, page 100) whose worktree real path equals the answered worktree's; the path comparison stays in the daemon | the same walk as the snapshot's agent status ([[paseo-agent-state]] § Worktree mapping) |
| Wake | `agents.ref(id).send(text, { activeTurnBehavior: "steer", messageId: <request id> })`, `text` = `agent-flow: a response to request <id> is available; read it from responses.jsonl` | content-free, so forged text can only cause a re-read ([[paseo-messaging]] § How a blocked agent waits) |
| Who builds it | core's `wakeOf(requestsText, id)`: the template, and the id only when `isRequestIdTaken` finds it on a schema-valid line of `requests.jsonl` (read through the daemon's confined reader) | the business rule is in core; the daemon reads the file and sends |
| Failure | no recipient, an agent listed without an id, no valid request line, an unreadable `requests.jsonl`, a failed `agents.list` or a rejected send: no wake, no retry, no rollback, the reply stays `answered` | the answer sits in `responses.jsonl`; the agent reads it on its next wake or poll |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Import `capture/shared`'s writer | the daemon may not import capture ([[snapshot-rpc]], reusing `capture/shared` confinement) |
| Refuse an id with no valid request line whole | the human's answer is still worth keeping; "floor" saves it and sends nothing |
| Put the answer in the wake | a forged client could send an agent text that passes for an answer ([[paseo-messaging]]) |

## Consequences / Constraints

- **Accepted cost**: about 40 lines of the confined append are duplicated from capture, held at the 100% mutation bar of `daemon/src` ([[snapshot-rpc]] Consequences).
- **User rulings**: an id outside the schema pattern is refused whole (`invalid-answer`); a valid id with no valid request line is saved with no wake; there is no RPC in #177 (it lands with #179); duplicate answers are saved without refusal (#179 owns that); the record of who answered is deferred to epic #6.
- **MUST**: the answer is in `responses.jsonl` before any wake is sent.
- **MUST NOT**: put the answer, a path or an error text in the wake, the reply or a log.
- **MUST NOT**: send to an agent whose `pendingPermissions` is non-empty or whose `attentionReason` is `permission` ([[paseo-messaging]] Consequences); `wakeOf` holds the guard and fails closed: a `pendingPermissions` that is neither a list, null nor absent gives no wake, and the answer stays saved.
- **Out of scope**: the RPC and the panel form (#179), the record of the answering human (epic #6).
