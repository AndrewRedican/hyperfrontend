import type { Sizes } from './metrics'
import type { SizeBundle, SizeFile, SizeReportView } from './report'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { bundledSizes } from './metrics'

/**
 * A report's entry points as the size page explores them: what importing each
 * costs once bundled and minified, what that bundle is made of, what it leaves
 * external, and each of its exports imported alone.
 *
 * A bundle's make-up is read from the bytes rollup rendered of each module,
 * which a report of format 2 records. A report of format 1 names the kept
 * files only, so there the make-up is estimated from each whole file minified
 * alone, and says so.
 */

/** Where the builder puts a vendored package's files. */
const VENDORED_PREFIX = '_dependencies/'

/** One package's part of a bundle. */
export interface BundlePart {
  /** The vendored package, or null for the package's own code. */
  readonly owner: string | null
  /** Its share of the bundle, from 0 to 1. */
  readonly share: number
  /** How many of its modules the bundle keeps. */
  readonly modules: number
}

/** One module a bundle keeps. */
export interface BundleModule {
  /** Its path in the tarball. */
  readonly path: string
  /** The vendored package it belongs to, or null for the package's own code. */
  readonly owner: string | null
  /** Its path inside the package it belongs to. */
  readonly name: string
  /** Its share of the bundle, from 0 to 1. */
  readonly share: number
}

/** What a bundle is made of. */
export interface Composition {
  /** Each package's part, the package's own first, then vendored packages by share. */
  readonly parts: readonly BundlePart[]
  /** Every kept module, by share. */
  readonly modules: readonly BundleModule[]
  /** Whether the shares are of rendered bytes, as measured; false where they are estimated from whole files. */
  readonly measured: boolean
}

/** One export of an entry imported alone. */
export interface ExportView {
  /** The export's name. */
  readonly name: string
  /** Its bundle minified, and compressed. */
  readonly sizes: Sizes
  /** The bundle it is measured from, for its make-up. */
  readonly bundle: SizeBundle
}

/** One subpath of the manifest's `exports`. */
export interface EntryView {
  /** The subpath, `.` for the root. */
  readonly subpath: string
  /** What a consumer imports it by. */
  readonly specifier: string
  /** The subpath's targets by condition. */
  readonly conditions: readonly (readonly [string, string])[]
  /** The entry bundled with every export kept, minified and compressed; null without an `import` condition. */
  readonly sizes: Sizes | null
  /** What that bundle is made of; null without one. */
  readonly composition: Composition | null
  /** The bare specifiers the bundle leaves external; null without a bundle or in a report of format 1. */
  readonly external: readonly string[] | null
  /** Each export alone, largest first. */
  readonly exports: readonly ExportView[]
}

/**
 * The package a vendored file is a copy of: its owner as the report states
 * it, or, for a declaration the report names no owner for, the package its
 * path under `_dependencies/` names.
 *
 * @param file - A file of the report
 * @returns The vendored package's name, or null for the package's own file
 *
 * @example
 * ```typescript
 * vendoredOwner({ path: '_dependencies/@hyperfrontend/server/index.d.ts', owner: null }) // => '@hyperfrontend/server'
 * ```
 */
export function vendoredOwner(file: Pick<SizeFile, 'path' | 'owner'>): string | null {
  if (file.owner !== null) return file.owner
  const segments = file.path.split('/')
  if (!file.path.startsWith(VENDORED_PREFIX) || segments.length < 3) return null
  const [scope = '', name = ''] = segments.slice(1)
  return scope.startsWith('@') ? `${scope}/${name}` : scope
}

/**
 * A file's path inside the package it belongs to: under its vendored package's folder for a copy, as it is for the package's own.
 *
 * @param file - A file of the report
 * @returns The path relative to that package's root
 *
 * @example
 * ```typescript
 * pathInPackage({ path: '_dependencies/@hyperfrontend/server/kernel/index.mjs', owner: '@hyperfrontend/server' }) // => 'kernel/index.mjs'
 * ```
 */
export function pathInPackage(file: Pick<SizeFile, 'path' | 'owner'>): string {
  const owner = vendoredOwner(file)
  return owner === null ? file.path : file.path.slice(VENDORED_PREFIX.length + owner.length + 1)
}

/**
 * What a bundle is made of, package by package and module by module.
 *
 * @param bundle - An entry's bundle, or an export's
 * @param files - The report's files, by path
 * @returns The parts and the modules; shares add up to 1 for a bundle that keeps anything
 *
 * @example
 * ```typescript
 * compositionOf(entry.bundle, filesByPath(report)).parts // => [{ owner: null, share: 0.71, modules: 9 }, { owner: '@hyperfrontend/server', share: 0.29, modules: 16 }]
 * ```
 */
export function compositionOf(bundle: SizeBundle, files: ReadonlyMap<string, SizeFile>): Composition {
  const weights = bundle.files.map((path, index) => bundle.rendered?.[index] ?? files.get(path)?.loaded?.min ?? files.get(path)?.raw ?? 0)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const modules = bundle.files
    .map((path, index): BundleModule => {
      const file = files.get(path) ?? { path, owner: null }
      return { path, owner: vendoredOwner(file), name: pathInPackage(file), share: total === 0 ? 0 : (weights[index] as number) / total }
    })
    .sort((left, right) => right.share - left.share)
  const parts = [...createSet(modules.map((module) => module.owner))]
    .map((owner): BundlePart => {
      const owned = modules.filter((module) => module.owner === owner)
      return { owner, share: owned.reduce((sum, module) => sum + module.share, 0), modules: owned.length }
    })
    .sort((left, right) => (left.owner === null ? -1 : right.owner === null ? 1 : right.share - left.share))
  return { parts, modules, measured: bundle.rendered !== null }
}

/**
 * A report's files by path, for reading a bundle's make-up.
 *
 * @param report - The version's size analysis
 * @returns The files, keyed by path
 */
export function filesByPath(report: SizeReportView): ReadonlyMap<string, SizeFile> {
  return createMap(report.files.map((file) => [file.path, file] as const))
}

/**
 * Every entry point of a report, in the manifest's order.
 *
 * @param report - The version's size analysis
 * @returns The entries, each with its bundle's sizes, make-up, external imports and exports
 */
export function entryViews(report: SizeReportView): EntryView[] {
  const files = filesByPath(report)
  return report.entries.map((entry): EntryView => {
    const exported = (entry.exports ?? []).map((item): ExportView => ({ name: item.name, sizes: bundledSizes(item), bundle: item }))
    return {
      subpath: entry.subpath,
      specifier: entry.subpath === '.' ? report.name : `${report.name}${entry.subpath.slice(1)}`,
      conditions: entry.conditions,
      sizes: entry.bundle === null ? null : bundledSizes(entry.bundle),
      composition: entry.bundle === null ? null : compositionOf(entry.bundle, files),
      external: entry.bundle?.external ?? null,
      exports: exported.sort((left, right) => right.sizes[0] - left.sizes[0] || left.name.localeCompare(right.name)),
    }
  })
}

/** An entry whose bundle holds code. */
export interface CodeEntry extends EntryView {
  /** Its bundle's sizes. */
  readonly sizes: Sizes
  /** Its bundle's make-up. */
  readonly composition: Composition
}

/**
 * The entries whose bundles hold code, largest first: an entry of types alone bundles to nothing and costs no import anything.
 *
 * @param entries - A report's entries
 * @returns The entries that cost an import something
 */
export function codeEntries(entries: readonly EntryView[]): CodeEntry[] {
  return entries
    .filter((entry): entry is CodeEntry => entry.sizes !== null && entry.sizes[0] > 0)
    .sort((left, right) => right.sizes[0] - left.sizes[0])
}

/**
 * The share of a bundle that vendored packages take.
 *
 * @param composition - A bundle's make-up
 * @returns The share, from 0 to 1
 */
export function vendoredShare(composition: Composition): number {
  return composition.parts.reduce((sum, part) => sum + (part.owner === null ? 0 : part.share), 0)
}

/**
 * The middle share an entry's exports take of it: how much of the entry a typical single import keeps.
 *
 * @param entry - An entry with a bundle
 * @returns The median of each export's minified size over the entry's, from 0 to 1; null for an entry that exports nothing or bundles to nothing
 *
 * @example
 * ```typescript
 * medianExportShare(entry) // => 0.06
 * ```
 */
export function medianExportShare(entry: EntryView): number | null {
  if (entry.sizes === null || entry.sizes[0] === 0 || entry.exports.length === 0) return null
  const shares = entry.exports.map((item) => item.sizes[0] / (entry.sizes as Sizes)[0]).sort((left, right) => left - right)
  const middle = shares.length >> 1
  return shares.length % 2 === 1 ? (shares[middle] as number) : ((shares[middle - 1] as number) + (shares[middle] as number)) / 2
}
