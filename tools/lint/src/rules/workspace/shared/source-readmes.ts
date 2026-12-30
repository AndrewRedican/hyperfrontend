/**
 * The READMEs under a publishable library's sources and the API each one documents. A sub-module
 * README documents a `package.json#exports` entry: it sits in the directory that holds the entry's
 * source, or in the directory under `src` that the entry's key names (`./queue` and
 * `src/queue/README.md`), where the documentation site also looks. A README in `src/<name>` that
 * matches no entry documents every entry whose key ends in `/<name>`, as an isomorphic package's
 * shared `src/channel/README.md` documents `./browser/channel` and `./node/channel`, the way the
 * documentation site renders it. Any other README under `src` documents a source folder, and is
 * read against the exports of the whole package. A package's
 * own README, beside its manifest, is neither.
 *
 * @module rules/workspace/shared/source-readmes
 */

import { basename, dirname, join, posix, relative, sep } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries as entriesOf, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isPublishableLibrary, projectRootOf, readPackageFile, resolveModule } from '@hyperfrontend/workspace/lint'

/** One entry of a package: a key of its exports map and the source file it builds from. */
export interface PackageEntry {
  /** The key as the exports map writes it: `.`, `./queue`. */
  readonly subpath: string
  /** The absolute path of the source file the target resolves to. */
  readonly source: string
}

/** A README under a publishable library's sources. */
export interface SourceReadme {
  /** `submodule` for an entry's README, `internal` for a source folder's. */
  readonly kind: 'submodule' | 'internal'
  /** The library's absolute directory. */
  readonly project: string
  /** The package name, or null when the manifest names none. */
  readonly packageName: string | null
  /** The entries the README documents: those built from its directory, or every entry of the package. */
  readonly entries: readonly PackageEntry[]
}

/** Condition keys tried first when an exports target is an object of conditions. */
const CONDITIONS = ['import', 'default', 'require']

const entriesByProject = /*#__PURE__*/ createMap<string, readonly PackageEntry[]>()

/**
 * The first target of an exports value that resolves to a source file.
 *
 * @param manifest - The absolute path of the package's manifest
 * @param value - A target string, or an object of conditions
 * @returns The absolute source path, or null
 * @example
 * sourceOf('/repo/libs/a/package.json', { import: './src/q/index.js' }) // '/repo/libs/a/src/q/index.ts'
 */
function sourceOf(manifest: string, value: unknown): string | null {
  if (typeof value === 'string') return resolveModule(manifest, value)
  if (typeof value !== 'object' || value === null) return null
  const conditions = value as Record<string, unknown>
  const ordered = [...CONDITIONS.filter((key) => key in conditions), ...keys(conditions).filter((key) => !CONDITIONS.includes(key))]
  for (const key of ordered) {
    const source = sourceOf(manifest, conditions[key])
    if (source !== null) return source
  }
  return null
}

/**
 * The entries of a package whose targets resolve to source files, read once per process. A
 * pattern key and `./package.json` are not entries.
 *
 * @param project - The library's absolute directory
 * @returns The entries, in the order the exports map lists them
 * @example
 * packageEntries('/repo/libs/network-protocol') // [{ subpath: './queue', source: '/repo/libs/network-protocol/src/lib/queue/index.ts' }, ...]
 */
export function packageEntries(project: string): readonly PackageEntry[] {
  const known = entriesByProject.get(project)
  if (known !== undefined) return known
  const manifest = join(project, 'package.json')
  const exports = readPackageFile(project)?.exports
  const map: Record<string, unknown> =
    typeof exports === 'object' && exports !== null && keys(exports).some((key) => key.startsWith('.'))
      ? (exports as Record<string, unknown>)
      : { '.': exports }
  const entries: PackageEntry[] = []
  for (const [subpath, value] of entriesOf(map)) {
    if (subpath.includes('*') || subpath === './package.json') continue
    const source = sourceOf(manifest, value)
    if (source !== null) entries.push({ subpath, source })
  }
  entriesByProject.set(project, entries)
  return entries
}

/**
 * Classifies a README under a publishable library's `src` directory.
 *
 * @param path - The README's absolute path
 * @returns What it documents, or null for any other file, a package's own README included
 * @example
 * sourceReadmeOf('/repo/libs/network-protocol/src/lib/queue/README.md')?.kind // 'submodule', beside the source of './queue'
 * sourceReadmeOf('/repo/libs/network-protocol/src/queue/README.md')?.kind // 'submodule', where the key names
 * sourceReadmeOf('/repo/libs/network-protocol/src/channel/README.md')?.entries.length // 2, the platform twins
 * sourceReadmeOf('/repo/libs/network-protocol/src/lib/README.md')?.kind // 'internal'
 * sourceReadmeOf('/repo/libs/network-protocol/README.md') // null
 */
export function sourceReadmeOf(path: string): SourceReadme | null {
  if (basename(path) !== 'README.md') return null
  const directory = dirname(path)
  const project = projectRootOf(directory)
  if (project === null || relative(project, directory).split(sep)[0] !== 'src' || !isPublishableLibrary(project)) return null
  const name = readPackageFile(project)?.name
  const packageName = typeof name === 'string' ? name : null
  const all = packageEntries(project)
  const direct = all.filter((entry) => dirname(entry.source) === directory || join(project, 'src', entry.subpath) === directory)
  const folder = relative(join(project, 'src'), directory).split(sep).join(posix.sep)
  const own = direct.length > 0 || folder === '' ? direct : all.filter((entry) => entry.subpath.endsWith(`${posix.sep}${folder}`))
  return own.length > 0
    ? { kind: 'submodule', project, packageName, entries: own }
    : { kind: 'internal', project, packageName, entries: all }
}
