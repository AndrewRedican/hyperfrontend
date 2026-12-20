/**
 * An entry of a package as a bundler takes it: rollup over the tarball's own files with the
 * manifest's `sideEffects` honoured and every bare specifier external, then terser. The same,
 * for each export of the entry alone. Each bundle records the files it retained, the bytes
 * rollup rendered of each and the specifiers it leaves external.
 *
 * @module size/bundle
 */

import type { OutputChunk, Plugin, RollupCache } from 'rollup'
import type { SizedBundle, SizedExport } from '@hyperfrontend/badges/size-report'
import { posix } from 'node:path'
import { rollup } from 'rollup'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { loadedOf, minified } from './measure'
import { resolveRelative } from './reach'

/** The ESM entry of one subpath, bundled whole and export by export. */
export interface BundledEntry {
  /** The entry with every export kept. */
  readonly bundle: SizedBundle
  /** Each export alone, by name. */
  readonly exports: readonly SizedExport[]
}

/** One rollup run, measured. */
interface Bundled {
  /** The minified bundle's loaded sizes, the files it retained, the bytes rendered of each and the specifiers it leaves external. */
  readonly sized: SizedBundle
  /** The names the bundle exports. */
  readonly exported: readonly string[]
  /** What rollup parsed, for the next run over the same package. */
  readonly cache: RollupCache | undefined
}

// note: the prefix every module id of the package carries, and the id of the module that re-exports one name
const ROOT = '/package/'
const ALONE = '\0size:alone'

/**
 * Tells whether a path matches one pattern of a manifest's `sideEffects`: a pattern without a slash matches a base name, `*` matches
 * within a segment and `**` across segments.
 *
 * @param path - A path inside the package.
 * @param pattern - The pattern as the manifest writes it.
 * @returns Whether it matches.
 */
function matchesSideEffect(path: string, pattern: string): boolean {
  const written = pattern.startsWith('./') ? pattern.slice(2) : pattern
  return matchesGlob(written.includes(posix.sep) ? path : posix.basename(path), written)
}

/**
 * Matches a text against a glob from its start: `**` matches any run of characters, `*` any run without a slash, anything else itself.
 *
 * @param text - What is matched.
 * @param glob - The pattern.
 * @returns Whether the whole text matches the whole pattern.
 */
function matchesGlob(text: string, glob: string): boolean {
  if (glob === '') return text === ''
  if (glob.startsWith('*')) {
    const across = glob.startsWith('**')
    const slash = text.indexOf(posix.sep)
    const run = across || slash === -1 ? text.length : slash
    for (let cut = 0; cut <= run; cut += 1) if (matchesGlob(text.slice(cut), glob.slice(across ? 2 : 1))) return true
    return false
  }
  return text[0] === glob[0] && matchesGlob(text.slice(1), glob.slice(1))
}

/**
 * The manifest's `sideEffects` as rollup asks it: whether a module of the package may have side effects.
 *
 * @param sideEffects - The manifest's member: `false`, an array of patterns, or anything else for "every module may".
 * @returns The answer for a module's path inside the package.
 *
 * @example A package that declares no side effects
 * ```typescript
 * moduleSideEffects(false)('index.mjs') // => false
 * ```
 */
export function moduleSideEffects(sideEffects: unknown): (path: string) => boolean {
  if (sideEffects === false) return () => false
  if (!isArray(sideEffects)) return () => true
  const patterns = sideEffects.filter((pattern): pattern is string => typeof pattern === 'string')
  return (path) => patterns.some((pattern) => matchesSideEffect(path, pattern))
}

/**
 * The plugin that serves the package's own files to rollup and leaves every bare specifier external.
 *
 * @param read - The text of a file of the package, or null for a path it does not hold.
 * @param alone - The text of the module that re-exports one name, or null.
 * @returns A plugin that loads the package's files from memory.
 */
function packagePlugin(read: (path: string) => string | null, alone: string | null): Plugin {
  return {
    name: 'size-package',
    resolveId(source, importer) {
      if (source === ALONE) return ALONE
      if (source.startsWith(ROOT)) return source
      if (!source.startsWith('./') && !source.startsWith('../')) return { id: source, external: true }
      // why: the entries are given by their ids, so a relative specifier is only ever named by a module of the package
      const resolved = resolveRelative((importer as string).slice(ROOT.length), source, (path) => read(path) !== null)
      return resolved === null ? null : `${ROOT}${resolved}`
    },
    load(id) {
      return id === ALONE ? alone : read(id.slice(ROOT.length))
    },
  }
}

/**
 * Bundles one module with rollup and minifies the result as ESM.
 *
 * @param input - The id of the module bundled.
 * @param read - The package's files.
 * @param sideEffects - The manifest's `sideEffects`, as rollup asks it.
 * @param cache - What an earlier bundle of the same package parsed, or undefined.
 * @param alone - The text of the module that re-exports one name, or null.
 * @returns The bundle's loaded sizes, retained files, rendered bytes and external specifiers, its exports and what rollup parsed.
 */
async function bundleOnce(
  input: string,
  read: (path: string) => string | null,
  sideEffects: (path: string) => boolean,
  cache: RollupCache | undefined,
  alone: string | null
): Promise<Bundled> {
  const build = await rollup({
    input,
    cache,
    plugins: [packagePlugin(read, alone)],
    treeshake: { moduleSideEffects: (id, external) => !external && id.startsWith(ROOT) && sideEffects(id.slice(ROOT.length)) },
    onwarn: () => undefined,
  })
  const { output } = await build.generate({ format: 'es', inlineDynamicImports: true })
  await build.close()
  const chunk = output[0] as OutputChunk
  const retained = entries(chunk.modules)
    .filter(([id, module]) => id.startsWith(ROOT) && module.renderedLength > 0)
    // why: rollup counts `renderedLength` in UTF-16 code units and a report holds bytes; a module that rendered anything has its code
    .map(([id, module]) => [id.slice(ROOT.length), Buffer.byteLength(module.code as string)] as const)
    .sort(([left], [right]) => (left < right ? -1 : 1))
  return {
    sized: {
      ...loadedOf(await minified(chunk.code, 'esm')),
      files: retained.map(([path]) => path),
      rendered: retained.map(([, bytes]) => bytes),
      // why: with dynamic imports inlined the chunk is the only one, so each import it keeps, static or dynamic, is of an external id
      external: [...createSet([...chunk.imports, ...chunk.dynamicImports])].sort(),
    },
    exported: chunk.exports,
    cache: build.cache,
  }
}

/**
 * Bundles one entry as a bundler takes it, every export kept, and then each export alone with rollup's cache of the first: the loaded
 * sizes of each, the package's files each retains, sorted by path, and the bytes rollup rendered of each file after tree-shaking and
 * before minification. Bare specifiers, which name peer dependencies, Node.js built-ins and the package's own dependencies, stay
 * external, and each bundle names the ones its retained code uses a binding of or imports dynamically, sorted and each once.
 *
 * @param target - The entry's ESM file, a path inside the package.
 * @param read - The text of a file of the package, or null for a path it does not hold.
 * @param sideEffects - The manifest's `sideEffects`.
 * @returns The entry bundled whole and export by export, exports by name.
 *
 * @example The root entry of a package
 * ```typescript
 * declare const read: (path: string) => string | null
 *
 * (await bundleEntry('index.mjs', read, false)).bundle.files // => ['_shared/a.mjs', 'index.mjs']
 * ```
 *
 * @example What rollup rendered of each file, and what the bundle leaves external
 * ```typescript
 * declare const read: (path: string) => string | null
 *
 * const { bundle, exports } = await bundleEntry('index.mjs', read, false)
 * bundle.rendered // => [1840, 312], of '_shared/a.mjs' and 'index.mjs'
 * bundle.external // => ['node:fs', 'node:path']
 * exports.map((alone) => [alone.name, alone.external]) // => [['join', ['node:path']], ['version', []]]
 * ```
 */
export async function bundleEntry(target: string, read: (path: string) => string | null, sideEffects: unknown): Promise<BundledEntry> {
  const effects = moduleSideEffects(sideEffects)
  const entry = `${ROOT}${posix.normalize(target)}`
  const whole = await bundleOnce(entry, read, effects, undefined, null)
  const exports: SizedExport[] = []
  for (const name of [...whole.exported].sort()) {
    const written = /^[A-Za-z_$][\w$]*$/.test(name) ? name : stringify(name)
    const alone = await bundleOnce(ALONE, read, effects, whole.cache, `export { ${written} } from ${stringify(entry)}`)
    exports.push({ name, ...alone.sized })
  }
  return { bundle: whole.sized, exports }
}
