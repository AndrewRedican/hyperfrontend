import type { Plugin, RollupCache } from 'rollup'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { rollup } from 'rollup'
import ts from 'typescript'
import { describe, expect, it } from '@hyperfrontend/testing'

// note: the id of the module a bundle starts from, written by each test
const ENTRY = '\0tree-shaking:entry'
const SOURCE_ROOT = import.meta.dirname
const INDEX = join(SOURCE_ROOT, 'index.ts')

/**
 * Resolves nexus's own sources the way the test runner does, compiling each to JavaScript with its comments kept, and leaves every
 * bare specifier external.
 *
 * @param entry - The code of the module the bundle starts from.
 * @returns The rollup plugin.
 */
function sourcePlugin(entry: string): Plugin {
  return {
    name: 'nexus-source',
    resolveId(source, importer) {
      if (source === ENTRY) return ENTRY
      if (!source.startsWith('.') && !isAbsolute(source)) return { id: source, external: true }
      const path = resolve(importer === undefined || importer === ENTRY ? SOURCE_ROOT : dirname(importer), source)
      return [`${path}.ts`, join(path, 'index.ts'), path].find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null
    },
    load(id) {
      if (id === ENTRY) return entry
      const code = readFileSync(id, 'utf8')
      if (id.endsWith('.json')) return `export default ${code}`
      return ts.transpileModule(code, {
        fileName: id,
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, removeComments: false },
      }).outputText
    },
  }
}

let cache: RollupCache | undefined

/**
 * Bundles one entry over nexus's sources with every module of its own kept for its top-level effects, which is how a bundler sees the
 * published entry: there the sources are one file, so a module cannot be dropped whole and only what is proven free of effects goes.
 *
 * @param entry - The code of the module the bundle starts from.
 * @returns The source files the bundle renders any code of, relative to `src`.
 */
async function renderedModules(entry: string): Promise<string[]> {
  const build = await rollup({
    input: ENTRY,
    cache,
    plugins: [sourcePlugin(entry)],
    treeshake: { moduleSideEffects: (_id, external) => !external },
    onwarn: () => undefined,
  })
  cache = build.cache
  const { output } = await build.generate({ format: 'es' })
  await build.close()
  return Object.entries(output[0].modules)
    .filter(([id, module]) => id !== ENTRY && module.renderedLength > 0)
    .map(([id]) => relative(SOURCE_ROOT, id).split(sep).join(posix.sep))
}

describe('tree shaking', () => {
  it('leaves none of the entry behind when it is imported only for its effects', async () => {
    expect(await renderedModules(`import ${JSON.stringify(INDEX)}`)).toEqual([])
  })

  it('bundles one filter without the broker or the channel', async () => {
    const rendered = await renderedModules(`export { byType } from ${JSON.stringify(INDEX)}`)
    expect(rendered.filter((path) => path.startsWith('broker/') || path.startsWith('channel/'))).toEqual([])
  })
})
