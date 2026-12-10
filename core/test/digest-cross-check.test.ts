import { createHash } from 'node:crypto'
import { digestOf } from '@agent-flow/core/drift'
import { describe, expect, it } from 'vitest'
import { sha256Hex } from '../src/drift/digest'

// Lives here, not beside digest.ts: core/src may not import node:crypto, even in a test (import-boundary.test.ts).
// The daemon hashes a worktree path the same way (daemon/src/snapshot/read-agent-flow-file.ts:103).
const daemonHash = (text: string): string => createHash('sha256').update(text).digest('hex')

// Every length up to three blocks crosses each padding edge (55/56 and 119/120 bytes); then UTF-8 cases.
const subjects = [
  ...Array.from({ length: 193 }, (_, length) => 'x'.repeat(length)),
  'é',
  'docs/日本語/plan.md',
  'emoji 🚀 path',
  'lone surrogate \uD800',
  // Security F4 on #235: a failure message mixing 2-, 3- and 4-byte UTF-8, and one spanning about
  // ten blocks of multi-byte UTF-8 (the other UTF-8 cases fit in one block).
  'expected «café» to be 東京 🚀\u{1F600}',
  `${'é🚀'.repeat(100)} at core/src/drift/loop.test.ts:12`,
]

describe('core digest against the daemon node:crypto hash', () => {
  it.each(subjects)('gives the same SHA-256 for %j', (subject) => {
    expect(sha256Hex(subject)).toBe(daemonHash(subject))
  })

  it.each(subjects)('gives the first 32 hex characters of that hash as the id suffix of %j', (subject) => {
    expect(digestOf(subject)).toBe(daemonHash(subject).slice(0, 32))
  })
})
