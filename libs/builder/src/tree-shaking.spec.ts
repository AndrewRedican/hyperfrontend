import type { Plugin, RollupCache } from 'rollup'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { rollup } from 'rollup'
import ts from 'typescript'
import { describe, expect, it } from '@hyperfrontend/testing'

// note: the id of the module a bundle starts from, written by each test
const ENTRY = '\0tree-shaking:entry'
const SOURCE_ROOT = import.meta.dirname

/**
 * The source file of each subpath the manifest exports.
 *
 * @returns Each subpath with the path of its source file.
 */
function exportedEntries(): (readonly [string, string])[] {
  const manifest = createRequire(import.meta.url)('../package.json') as { exports: Record<string, string> }
  return Object.entries(manifest.exports)
    .filter(([subpath]) => subpath !== './package.json')
    .map(([subpath, target]) => [subpath, join(dirname(SOURCE_ROOT), target.replace(/\.js$/, '.ts'))] as const)
}

/**
 * Resolves the package's own sources the way the test runner does, compiling each to JavaScript with its comments kept, and leaves
 * every bare specifier external.
 *
 * @param entry - The code of the module the bundle starts from.
 * @returns The rollup plugin.
 */
function sourcePlugin(entry: string): Plugin {
  return {
    name: 'builder-source',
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
 * Bundles one entry over the package's sources with every module of its own kept for its top-level effects, which is how a bundler
 * sees a published entry: there the sources are one file, so a module cannot be dropped whole and only what is proven free of effects
 * goes.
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

// note: The entries a process is started on: each runs its job when it is the main module, so its start-up check and what the job reaches stay
const WORKERS: readonly string[] = ['./bin/native/worker', './bundle/dependencies/worker', './bundle/rollup/worker']

let bundled: Promise<Record<string, string[]>> | undefined

/**
 * Bundles every entry once, each imported only for its effects.
 *
 * @returns The source files each subpath's bundle renders any code of.
 */
function renderedByEntry(): Promise<Record<string, string[]>> {
  bundled ??= (async () => {
    const rendered: Record<string, string[]> = {}
    for (const [subpath, file] of exportedEntries()) rendered[subpath] = await renderedModules(`import ${JSON.stringify(file)}`)
    return rendered
  })()
  return bundled
}

describe('tree shaking', () => {
  it('leaves nothing of any entry but a worker behind when it is imported only for its effects', async () => {
    const rendered = Object.entries(await renderedByEntry()).filter(([subpath]) => !WORKERS.includes(subpath))
    expect(Object.fromEntries(rendered)).toEqual(Object.fromEntries(rendered.map(([subpath]) => [subpath, []])))
  })

  it('keeps the start-up check of each worker entry, which runs its job when it is the main module', async () => {
    const rendered = await renderedByEntry()
    expect(WORKERS.filter((subpath) => rendered[subpath]?.includes(posix.join(subpath, 'index.ts')))).toEqual(WORKERS)
  })

  it('keeps a worker out of every other entry, so importing one never starts a job', async () => {
    const rendered = Object.entries(await renderedByEntry()).filter(([subpath]) => !WORKERS.includes(subpath))
    expect(rendered.flatMap(([, modules]) => modules.filter((module) => module.includes('/worker/')))).toEqual([])
  })
})
