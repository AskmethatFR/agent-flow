---
id: "drift-digest"
type: "technical"
owner: "architect"
status: "current"
updated: "2026-12-10"
relations:
  depends-on: ["drift-detection", "workspace-layout-core-boundary"]
  related: ["verified-facts", "request-scope-contracts"]
answers:
  - "How is the suffix of a drift item id computed?"
  - "Why a hand-written SHA-256 in core, and what pins it?"
  - "Why 128 bits, and why a cryptographic hash for a key that is not a defence?"
  - "How is a subject turned into bytes, and does it match the daemon's node:crypto hash?"
  - "Which options were rejected?"
decided_in:
  - "#215"
---

# Drift item ids: a pure SHA-256 digest in core, truncated to 128 bits

> **One-liner**: `digestOf(subject)` (`@agent-flow/core/drift`) returns the first 32 lowercase hex characters (128 bits) of the SHA-256 of the subject's UTF-8 bytes. The item id is `drift:<kind>:<digestOf(subject)>`. A hand-written FIPS 180-4 SHA-256 in `core/src/drift/digest.ts` computes it. NIST vectors pin it, and a test checks it against `node:crypto`.
> **Links**: [[drift-detection]] (section 1 rule 1, section 4 row S0, section 6), [[workspace-layout-core-boundary]] (core imports no Node built-in), [[verified-facts]] (the daemon's `node:crypto` hash of the worktree path, `daemon/src/snapshot/read-agent-flow-file.ts:103`).

## Context

Drift items are computed on every poll, not stored ([[drift-detection]] section 1). An answer must find its item again on the next poll, so the id must be a stable function of what the item is about (its subject). Core computes the items, and core may not import `node:crypto` or any host API ([[workspace-layout-core-boundary]]). Section 4 makes the digest its own slice, S0, ahead of S1 (computed items) and S3 (answer record). Lane A writes the ADRs for these slices in order: this one is S0's, and S1 and S3 add theirs.

## Decision / Specification

| Concern | Decision | Rationale |
|---|---|---|
| Function | `digestOf(subject: string): string`, exported from `core/src/drift/index.ts`; `sha256Hex(text)` stays inside the module | the id suffix is the only thing a caller needs |
| Algorithm | SHA-256 per FIPS 180-4, written by hand in `core/src/drift/digest.ts` | no dependency; the boundary rule forbids `node:crypto` in core |
| Bytes | the subject's UTF-8 encoding (`TextEncoder`); a lone surrogate becomes U+FFFD | `createHash().update(string)` does the same, so core and daemon agree on every string |
| Length | first 32 hex characters of the 64 (sha256/128) | collisions need about 2^64 work and preimages 2^128; enough for a key, and short in the panel and in `responses.jsonl` |
| Bit length field | written as a full 64-bit big-endian word | correct beyond 512 MiB, at no cost |
| Pinning | FIPS 180-2 appendix B vectors (`abc`, the 448-bit and the one-million-`a` messages), the 896-bit message, and the CAVP zero-length message, byte for byte (`core/src/drift/digest.test.ts`) | a hand-written hash is only trusted once the published vectors pin it |
| Cross-check | `core/test/digest-cross-check.test.ts` compares `sha256Hex` and `digestOf` with `node:crypto` for every length from 0 to 192 bytes (each padding edge) and for multi-byte and lone-surrogate strings | the boundary scanner reads every file under `core/src`, tests included, so a test that imports `node:crypto` lives in `core/test`, beside the scanner |
| Threat model | the id is a stable key, not a defence (Q1: a hostile agent is out of scope) | forged answers are stopped by the answer record and the reserved `drift:` prefix ([[drift-detection]] section 6), not by the digest |

### Considered and rejected

Section 1 of [[drift-detection]] lists these, under "Rejected":

| Option | Why rejected |
|---|---|
| Hashing in the daemon | core computes the items; an id from the host would put a business rule in the adapter and make every host hash the same way |
| `@noble/hashes` | a runtime dependency for about 60 lines that the NIST vectors already pin |
| A non-cryptographic hash (FNV, djb2, xxHash) | an agent can craft a subject that collides with an approved item's id, so an approval could pass to a different item |
| Appending to `requests.jsonl`, diffing in the hooks, a glob engine for scope entries | not about the id; ruled in [[drift-detection]] and recorded by later slices |

## Consequences / Constraints

- **MUST**: every drift item id suffix comes from `digestOf`; no surface or host computes its own.
- **MUST**: a change to the bytes that are hashed (encoding, subject shape) changes every id and orphans every recorded answer; treat it as a contract change.
- **MUST NOT**: import `node:crypto` (or any hash package) into `core/src`; the import-boundary test fails the build.
- **Cost**: one 64-word schedule and one 8-word state array per 64-byte block; subjects are short, and only the one-million-`a` vector is large.

## Open questions / Gaps

- [ ] The subject format per kind (which fields, which separator) is decided by S1 and later detector slices, not here.
