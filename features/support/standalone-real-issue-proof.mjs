#!/usr/bin/env node
import { fileURLToPath } from 'node:url'

process.env.TSX_DISABLE_CACHE = '1'
const { register } = await import('tsx/esm/api')

register({ tsconfig: fileURLToPath(new URL('../../tsconfig.json', import.meta.url)) })

const { runProofCommand } = await import('./standalone-real-issue-proof.ts')

process.exitCode = await runProofCommand(
  process.argv.slice(2),
  (text) => process.stdout.write(text),
  (text) => process.stderr.write(text),
)
