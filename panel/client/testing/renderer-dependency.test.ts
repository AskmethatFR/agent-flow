import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const self = fileURLToPath(import.meta.url)
const manifest = JSON.parse(readFileSync(join(repoRoot, 'panel/package.json'), 'utf8')) as {
  devDependencies: Record<string, string>
}
const lockText = readFileSync(join(repoRoot, 'package-lock.json'), 'utf8')
const lock = JSON.parse(lockText) as { packages: Record<string, unknown> }
const deprecatedRenderers = ['react-test-renderer', '@types/react-test-renderer']

const sourceFiles = ['panel', 'features'].flatMap((directory) =>
  readdirSync(join(repoRoot, directory), { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/.test(path) && !path.includes('node_modules'))
    .map((path) => join(repoRoot, directory, path))
    .filter((path) => path !== self)
    .map((path) => ({ path: relative(repoRoot, path), text: readFileSync(path, 'utf8') })),
)

const importsOf = (text: string): string[] => ts.preProcessFile(text, true, true).importedFiles.map((file) => file.fileName)

const deprecatedImports = sourceFiles.flatMap(({ path, text }) =>
  importsOf(text)
    .filter((name) => deprecatedRenderers.some((renderer) => name === renderer || name.startsWith(`${renderer}/`)))
    .map((name) => `${path}: ${name}`),
)

describe('renderer dependency', () => {
  it('keeps deprecated renderers out of the panel manifest', () => {
    expect(manifest.devDependencies['test-renderer']).toBe('1.1.0')
    expect(deprecatedRenderers.filter((renderer) => renderer in manifest.devDependencies)).toEqual([])
  })

  it('locks the supported renderer and none of the deprecated ones', () => {
    expect(lock.packages['node_modules/test-renderer']).toBeDefined()
    expect(deprecatedRenderers.filter((renderer) => lockText.includes(renderer))).toEqual([])
  })

  it('keeps deprecated renderer imports out of panel and features source', () => {
    expect(deprecatedImports).toEqual([])
  })
})
