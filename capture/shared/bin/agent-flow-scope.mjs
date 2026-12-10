#!/usr/bin/env node
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

process.env.TSX_DISABLE_CACHE = '1'
const { register } = await import('tsx/esm/api')

register({ tsconfig: fileURLToPath(new URL('../../../tsconfig.json', import.meta.url)) })

const { runScopeCommand } = await import('../src/scope-write/command.ts')

process.exitCode = runScopeCommand(
  process.argv.slice(2),
  homedir(),
  (text) => process.stdout.write(text),
  (text) => process.stderr.write(text),
)
