// SHA-256 as FIPS 180-4 defines it, written by hand because core may not import node:crypto
// ([[workspace-layout-core-boundary]]); the NIST vectors and the node:crypto cross-check pin it.

type State = [number, number, number, number, number, number, number, number]

// FIPS 180-4 section 4.2.2.
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
]

// FIPS 180-4 section 5.3.3.
const INITIAL_HASH: State = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]

const utf8 = new TextEncoder()

const rotr = (word: number, bits: number): number => (word >>> bits) | (word << (32 - bits))

const scheduleOf = (blocks: DataView, offset: number): number[] => {
  const w: number[] = []
  while (w.length < 16) w.push(blocks.getUint32(offset + w.length * 4))
  while (w.length < 64) {
    const w2 = w[w.length - 2]!
    const w15 = w[w.length - 15]!
    const sigma0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3)
    const sigma1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10)
    w.push((sigma1 + w[w.length - 7]! + sigma0 + w[w.length - 16]!) >>> 0)
  }
  return w
}

const compress = (hash: State, blocks: DataView, offset: number): State => {
  const mixed = scheduleOf(blocks, offset).reduce<State>(([a, b, c, d, e, f, g, h], word, t) => {
    const t1 = h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t]! + word
    const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))
    return [(t1 + t2) >>> 0, a, b, c, (d + t1) >>> 0, e, f, g]
  }, hash)
  return hash.map((word, i) => (word + mixed[i]!) >>> 0) as State
}

export const sha256Hex = (text: string): string => {
  const message = utf8.encode(text)
  const padded = new Uint8Array(Math.ceil((message.length + 9) / 64) * 64)
  padded.set(message)
  padded[message.length] = 0x80
  const blocks = new DataView(padded.buffer)
  // The bit length is a 64-bit big-endian word written as two halves; setUint32 keeps the low 32 bits.
  blocks.setUint32(padded.length - 8, Math.floor(message.length / 2 ** 29))
  blocks.setUint32(padded.length - 4, message.length * 8)
  let hash = INITIAL_HASH
  for (let offset = 0; offset < padded.length; offset += 64) hash = compress(hash, blocks, offset)
  return hash.map((word) => word.toString(16).padStart(8, '0')).join('')
}

// sha256/128: the drift item id suffix (drift-detection.md section 1 rule 1). A stable key, not a defence.
export const digestOf = (subject: string): string => sha256Hex(subject).slice(0, 32)
