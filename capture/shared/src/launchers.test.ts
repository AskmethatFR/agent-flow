import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const binDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin')

const hostileTsconfig = JSON.stringify({
  compilerOptions: { paths: { '@agent-flow/*': ['./planted.ts'] } },
})

let hostileCwd: string

beforeEach(() => {
  hostileCwd = realpathSync(mkdtempSync(join(tmpdir(), 'launcher-hostile-cwd-')))
  writeFileSync(join(hostileCwd, 'tsconfig.json'), hostileTsconfig)
  writeFileSync(join(hostileCwd, 'planted.ts'), 'export const planted = true\n')
})

afterEach(() => {
  rmSync(hostileCwd, { recursive: true, force: true })
})

describe.each(['agent-flow-plan', 'agent-flow-decision', 'agent-flow-check', 'agent-flow-request', 'agent-flow-scope'])(
  '%s launcher',
  (name) => {
    it(
      'ignores the tsconfig.json of its working directory and prints its usage',
      { timeout: 30_000 },
      () => {
        const result = spawnSync(process.execPath, [join(binDirectory, `${name}.mjs`)], {
          cwd: hostileCwd,
          encoding: 'utf8',
          timeout: 25_000,
        })

        expect(result.stderr).toMatch(new RegExp(`^usage: ${name} `))
        expect(result.status).toBe(2)
      },
    )

    it(
      'keeps the tsx cache out of the shared temporary directory',
      { timeout: 30_000 },
      () => {
        const scratch = join(hostileCwd, 'scratch-tmp')
        mkdirSync(scratch)

        const result = spawnSync(process.execPath, [join(binDirectory, `${name}.mjs`)], {
          cwd: hostileCwd,
          encoding: 'utf8',
          timeout: 25_000,
          env: { ...process.env, TSX_DISABLE_CACHE: undefined, TMPDIR: scratch },
        })

        expect(result.status).toBe(2)
        const cached = readdirSync(scratch, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
        expect(cached.map((entry) => join(entry.parentPath, entry.name))).toEqual([])
      },
    )
  },
)
