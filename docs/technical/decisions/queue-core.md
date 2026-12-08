---
id: "queue-core"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-08"
relations:
  depends-on: ["request-scope-contracts", "snapshot-contract"]
  related: ["snapshot-rpc", "decisions-jsonl-schema"]
answers:
  - "When is a request pending, and which answer settles it?"
  - "In which order does core list the pending requests, and who may re-sort them?"
  - "What does the queue give when requests.jsonl or responses.jsonl is missing, unreadable or too large?"
  - "How many requests does the queue carry, and what happens to the rest?"
  - "Are the errors of the queue capped as a whole?"
  - "Why was the queue a separate reader first, and where did it join the snapshot ([[queue-snapshot]])?"
  - "What can an agent do to its own place in the queue?"
decided_in:
  - "#176"
---

# Core queue: pending requests, order, cap and failures

> **One-liner**: `queueOf(requests, responses, now)` is a pure, never-throwing core reader that lists the requests with no valid answer, oldest `at` first, at most 50, each with its waiting time; an unusable file is one error, never a thrown error, and the queue stays visible when only the answers are unusable.
> **Links**: [[request-scope-contracts]] (the frozen request and response lines it reads), [[snapshot-contract]] (the instant rule, the closed failure codes), [[snapshot-rpc]] (the wire the queue joins in #178), [[decisions-jsonl-schema]] (line framing and error cap).

## Context

Phase 4 needs the "To decide" queue computed once in core so that no surface re-derives it ([[request-scope-contracts]] left "which answer counts" to Phase 4). `queueOf` lives in `core/src/snapshot/snapshot.ts` and is exported from `@agent-flow/core/snapshot`.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Pending | a request is pending when no valid line of `responses.jsonl` carries its id | the id is the correlation key; a line the contract refuses answers nothing |
| Order | oldest `at` first, stable on ties (file order); a request whose `at` is not an instant ([[snapshot-contract]] instant rule) comes last, in file order, with no waiting time; computed once in core, no surface re-sorts | one order for every surface; the panel never computes |
| Answer rule | the first valid answer in file order wins; the answer's own `at` is not used, so a second answer, or an answer to no request, changes nothing and is no error | the log is append-only and ids may repeat ([[request-scope-contracts]]); only "answered or not" is read |
| Waiting time | `now` minus the request's `at`, in the [[snapshot-contract]] `timeSpent` shape; none when `at` is not an instant, is after `now`, or `now` is not a date | same untrusted-timestamp stance as step time |
| Parse cost | each `at` is parsed once per request, before the sort, never in the comparator | the cost bound of [[snapshot-contract]] (CWE-407) |
| Cap | at most 50 requests (`MAX_QUEUED_REQUESTS`), applied after the answers and the sort: the 50 oldest are kept, the rest counted in `omittedRequests`; an answered request is never counted | the cap follows the order, not the file |
| `requests.jsonl` unusable | `missing`: empty queue, `omittedRequests` 0, no error; `unreadable` or `too-large`, or a text over `MAX_TEXT_LENGTH` handed to core: empty queue, `requestsUnreadable` true (#191) and one error on `requests.jsonl` (`cannot be read`, `exceeds 1048576 characters`), `location` and `field` `null` | a worktree with no request yet is normal; the codes are the closed set of [[snapshot-contract]] |
| `responses.jsonl` unusable | `missing`: no error, every request pending; `unreadable` or `too-large`: every request stays listed, plus one error on `responses.jsonl`; an oversize responses text given as text gives the same error through the line reader | an answers file nobody can read must not hide the requests; the unusable-file mapping is shared by both files |
| Errors | `requests.jsonl` errors first, then `responses.jsonl` errors; each in file order, a bad line reported by its line number, the line text never echoed, later lines stay readable | the shared line reader of [[request-scope-contracts]] |
| Error cap | no combined cap on `Queue.errors`: each file is capped by the line reader at `MAX_ERRORS + 1` (101), so the total is bounded by 2 * (`MAX_ERRORS` + 1) = 202; the AC4 bound is about requests | one more cap would hide the second file's errors behind the first |
| Surface | a separate reader, `queueOf`, until the snapshot and the wire join it in #178 | see below |

### Considered and rejected

| Option | Why rejected |
|---|---|
| Add the queue to `Snapshot` now | the core `Snapshot` type is held equal to the wire zod schema by `panel/shared/snapshot-rpc.test.ts:48`; a field would change the frozen wire in a slice that owns no daemon or panel change; #178 joins them together |
| The answer's `at` decides "first" | an answer's `at` is agent- or host-written text; file order is the one order the log guarantees |
| Clamp a future `at` to `now` | it invents a time the writer did not give; a future `at` keeps its sort slot and shows no waiting time |
| A combined cap on `Queue.errors` | hides the errors of the second file |

## Consequences / Constraints

- **Accepted cost**: an agent can move its own request up the queue by writing an early `at`. The order is a display aid, not an authority, and the request text stays untrusted display text ([[snapshot-contract]]).
- **MUST**: a surface shows the queue in the order core gives it and never re-sorts it.
- **MUST NOT**: echo the text of a bad line in an error.
- **MUST**: `queueOf` stays pure and never throws; a host hands it a file's text or `{ unavailable: <code> }`.
- **Out of scope**: reading the files from the worktree, the wire and the panel (#178), writing answers, blocking the agent on a pending request.

## Open questions / Gaps

- [x] #178 decides how `Queue` joins `Snapshot` and the wire schema, additively ([[snapshot-contract]] evolution rule) — closed by [[queue-snapshot]]: two top-level fields, computed by `buildSnapshot` before the plan check.
