---
id: "verified-fact-2"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["verified-facts", "drift-detection", "loop-threshold"]
  related: ["decisions-jsonl-schema", "request-scope-contracts", "workspace-layout-core-boundary"]
answers:
  - "What does verified-fact:2 add to verified-facts.jsonl, and do verified-fact:1 lines stay valid?"
  - "How is a failing test kept for the loop detector without storing its failure message?"
  - "How is the failures field bounded, and what happens past a bound?"
decided_in:
  - "#235"
---

# ADR: verified-fact:2, failure fingerprints

> **One-liner**: `verified-facts.jsonl` lines may carry an optional `failures` list, at most 20 entries `{test, fingerprint}`, where `fingerprint` is the first 128 bits of the SHA-256 of the test's failure message, in lowercase hex, and the message itself is never stored. The schema `$id` moves to `urn:agent-flow:schema:verified-fact:2`; every verified-fact:1 line stays valid.
> **Links**: [[verified-facts]] (the sixth file, its fields and bounds), [[drift-detection]] (section 5 contract change, section 6 test reports, ruling Q4, slice S21), [[loop-threshold]] (the loop rule this feeds).

## Context

The Phase 5 loop detector counts the same test failing with the same message across runs ([[loop-threshold]]). Reports are not kept, only their extract in `verified-facts.jsonl`, and that extract must never carry failure text ([[verified-facts]], `MUST NOT` on persisting a report). So the line needs a key per failing test that is stable for the same message and carries none of it. Ruling Q4 of [[drift-detection]] makes this the only contract change of epic #6.

## Decision

| Concern | Decision |
|---|---|
| Field | optional `failures`: an array of `{test, fingerprint}`, no other key (`additionalProperties: false`) |
| Version | `$id` `urn:agent-flow:schema:verified-fact:2`; a line without `failures` is exactly a verified-fact:1 line and stays valid. A line carrying `failures` is a version 2 line |
| Tools | `failures` is allowed on `vitest` and `cucumber-js` lines and refused on `stryker` lines (`is not allowed`). The writer fills it for vitest now; cucumber-js is slice S25 |
| `test` | vitest: `<suite file> > <assertionResults[].fullName>`, where the suite file is `testResults[].name` made relative to the worktree realpath by the capture adapter (vitest writes it absolute, with the user's home: Security F1, CWE-200), with `/` separators on every host (Dev-lead F1). A failed test whose suite file is outside the worktree, on another Windows drive (Security F3), or is the worktree itself, is dropped, and so is one whose name holds the worktree or home path (a test named from `__filename`, Security F2). A non-empty string of at most `MAX_TEST_ID_LENGTH` (512) characters as written in the line, that is JSON-escaped without its quotes (a C0 control character or a lone surrogate counts 6, a quote or a backslash 2: Security F1, CWE-400), checked on the relative id |
| `fingerprint` | `^[0-9a-f]{32}$`: SHA-256 of the test's `failureMessages` joined by `\n`, first 32 hex digits (the 128-bit form of the drift ids, [[drift-detection]] section 1) |
| Cap | at most `MAX_FAILURES` (20) per line. The id is bounded in UTF-16 units as written, while the append cap of the file counts UTF-8 bytes (`confined-append.ts:68`). The worst line is about 11,700 UTF-16 units whatever the id holds, and about 32,200 bytes (under 32 KiB) when the ids are 3-byte characters JSON writes unescaped (`東`, U+2028): some 32 such runs fill the 1 MiB file, after which the append is refused whole (fail-closed, no partial line). ASCII ids give about 11,700 bytes, some 89 runs. Before the escaped bound, ids of control characters reached about 61 KB a line, 17 runs to fill the file |
| Empty | a run with no kept failure writes no `failures` field, so green lines keep the verified-fact:1 shape |
| Past a bound | the writer drops a failed test whose id is over 512 characters as written (never cuts it: a cut id could merge two tests into one key and raise a false loop) and keeps the 20 smallest test ids of the rest, sorted by id (UTF-16 code units, no locale), failures of one id in report order. Sorting before the cut keeps the same failures for the same red run even when vitest orders suites by completion under parallel workers, which would otherwise reset a streak (Dev-lead F2). The validator refuses a line past either bound |
| Malformed report entries | a suite, assertion, name or message of another shape is skipped; the report's counts are still written |
| Where | `core/src/snapshot/test-report.ts` lists the failed tests (in memory only); `core/src/drift/failure.ts` builds the id and applies the bounds and the fingerprint; the capture adapter (`fact-append.ts`) passes core's `digestOf` (`core/src/drift/digest.ts`, slice S0) as the fingerprint function and supplies the relative path (`node:path`, core holds no path API). The validator is `core/src/contracts/verified-facts.ts` |

The fingerprint hashes the raw message. Normalisation (paths, times, durations, ANSI codes) is slice S24: once it lands, the same message gives a different fingerprint than before it, so a streak spanning that change resets. That costs a missed loop, never a false one.

## Considered options

| Option | Verdict | Reason |
|---|---|---|
| `failures` of `{test, fingerprint}`, capped, under a new `$id` | Chosen | Additive: old lines stay valid; the loop key needs nothing else |
| Store the message, or a cut prefix of it | Rejected | Message text is untrusted and may hold paths and secrets; [[verified-facts]] forbids it |
| A `version` field on every line | Rejected | A second contract addition for no reader need; presence of `failures` marks version 2 |
| `failures: []` on every green test line | Rejected | Changes every existing line shape for no information: absence already means no failure (ruling Q3, absence resets) |
| Cut a long test id | Rejected | Two tests could share one key and raise a false loop |
| Hash in core | Chosen, once S0 landed | Core may not use `node:crypto`; S0's pure `digestOf` gives the same 32 hex digits, and the capture tests cross-check it against `node:crypto` |

## Consequences

- **MUST**: never write failure message text to `verified-facts.jsonl` or its host record; only the fingerprint.
- **MUST**: keep a line within `MAX_FAILURES` failures of at most `MAX_TEST_ID_LENGTH` characters each; the validator refuses the line otherwise, and the writer writes nothing for a refused line.
- **MUST**: a verified-fact:1 line stays valid under verified-fact:2.
- Supersedes [[verified-facts]] on two points: the row "Failure text: never read ... No fingerprint is built (story 5)" (the failure text is now read at capture, in memory, to build the fingerprint; it still reaches no fact and no error), and "No other field" of decision (e) (`failures` is now allowed). `features/phase-3/fact-capture.feature` S7 ("a red run keeps counts only") now expects its failure fingerprint on the line.
- Security review points: the test id is untrusted text stored within its bound, its file part relative to the worktree (F1); a suite path reached through a link to the worktree is not under its realpath, so its failure is dropped (a missed loop, never a leak). The name check (F2) is a plain substring match on the worktree realpath and the home as the host gives them: a name holding either in another spelling (a link to the home, an encoded path, another user's home) is not caught. No regular expression runs on report text (the only pattern, on `fingerprint`, is anchored and linear).
- **Accepted residual risk (Security F2)**: the fingerprint is an unsalted, fast hash. A failure message of low entropy (a short assertion such as `expected 2 to be 3`) can be recovered by hashing guesses against the stored fingerprint. Accepted: the file sits in the worktree of the same OS user who ran the tests and can read the reports themselves (ruling Q1, visible drift only), and a salt would add a host-state secret that the capture and every reader must share, to defend against a reader who already holds the reports. The fingerprint is not a secrecy guarantee for the message; it keeps the text out of the file, not out of reach of a guesser.
