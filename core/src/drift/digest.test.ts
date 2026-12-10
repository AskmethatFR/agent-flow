import { describe, expect, it } from 'vitest'
import { digestOf, sha256Hex } from './digest'

// FIPS 180-2 appendix B (one block, two blocks, one million "a") and the CAVP SHAVS zero-length message.
const nistVectors = [
  ['the empty message', '', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['"abc"', 'abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  [
    'the 448-bit message',
    'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  ],
  [
    'the 896-bit message',
    'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
  ],
  ['one million "a"', 'a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
] as const

describe('sha256Hex', () => {
  it.each(nistVectors)('matches the published digest of %s', (_name, message, published) => {
    expect(sha256Hex(message)).toBe(published)
  })
})

describe('digestOf', () => {
  it('gives the first 128 bits of the subject SHA-256 as 32 lowercase hex characters', () => {
    expect(digestOf('abc')).toBe('ba7816bf8f01cfea414140de5dae2223')
  })
})
