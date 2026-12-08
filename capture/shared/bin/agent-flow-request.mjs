#!/usr/bin/env node
import { fileURLToPath } from 'node:url'

process.env.TSX_DISABLE_CACHE = '1'
const { register } = await import('tsx/esm/api')

register({ tsconfig: fileURLToPath(new URL('../../../tsconfig.json', import.meta.url)) })

const { runRequestCommand } = await import('../src/request-append/command.ts')

process.exitCode = runRequestCommand(process.argv.slice(2), (text) => process.stderr.write(text))
