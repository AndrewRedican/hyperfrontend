/**
 * The size analysis of one published version: every file's shipped sizes and role, the loaded
 * sizes of what a consumer loads, each entry as a bundler takes it, each export alone, and the
 * headline a badge shows: the entries minified, from the smallest that holds code to the largest.
 *
 * @module size/analyse
 */

import type { SizedBundle, SizedEntry, SizedFile, SizeHeadlineFigure, SizeReport } from '@hyperfrontend/badges/size-report'
import type { PackedFile } from './tarball'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { sep } from 'node:path'
import { VERSION } from 'rollup'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { canonicalJson } from '@hyperfrontend/forge/runs'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { bundleEntry } from './bundle'
import { classify } from './classify'
import { flattenExports, importTarget } from './exports'
import { loadedFile, shippedSizes } from './measure'
import { reach } from './reach'
import { readNpmTarball } from './tarball'

/** The member of terser's manifest the report records. */
interface TerserManifest {
  /** Its version. */
  readonly version: string
}

/** The manifest members the analysis reads. */
interface Manifest {
  /** The package's name. */
  readonly name?: unknown
  /** The version. */
  readonly version?: unknown
  /** The entry points. */
  readonly exports?: unknown
  /** Which modules may have side effects. */
  readonly sideEffects?: unknown
}

/** An entry with an `import` condition, which the analysis bundled. */
interface BundledEntry extends SizedEntry {
  /** The entry bundled, every export kept. */
  readonly bundle: SizedBundle
}

// note: the version of terser the analysis minifies with, read from its own manifest as the working directory resolves it
const TERSER_VERSION = (createRequire(`${process.cwd()}${sep}`)('terser/package.json') as TerserManifest).version

/**
 * Runs a function over items with at most as many running at once as the machine has cores, answering in the items' order.
 *
 * @param items - What is run over, in order.
 * @param run - What each is given to.
 * @returns The answers, in the items' order.
 */
async function eachOnCores<Item, Answer>(items: readonly Item[], run: (item: Item) => Promise<Answer>): Promise<Answer[]> {
  const answers: Answer[] = []
  const width = availableParallelism()
  for (let start = 0; start < items.length; start += width) {
    answers.push(...(await promiseAll(items.slice(start, start + width).map(run))))
  }
  return answers
}

/**
 * The figure a size badge shows. A consumer pays for the entries it imports, so a package of several entries is headed by its largest
 * entry minified and its smallest other entry that holds code, an entry of types alone being free; the root alone would head a package
 * whose root is a facade, or holds types only, with a figure no import of it costs.
 *
 * @param entries - Every entry, in the manifest's order; the first of equal entries is taken.
 * @param packed - The bytes of the tarball, which head a package of no ESM entry.
 * @returns The largest entry and the smallest other, or the packed size.
 */
function headlineOf(entries: readonly SizedEntry[], packed: number): SizeHeadlineFigure {
  const bundled = entries.filter((entry): entry is BundledEntry => entry.bundle !== null)
  if (bundled.length === 0) return { kind: 'packed', entry: null, bytes: packed, smallest: null }
  const largest = bundled.reduce((top, entry) => (entry.bundle.min > top.bundle.min ? entry : top))
  const others = bundled.filter((entry) => entry !== largest && entry.bundle.min > 0)
  const smallest = others.length === 0 ? null : others.reduce((low, entry) => (entry.bundle.min < low.bundle.min ? entry : low))
  return {
    kind: 'min',
    entry: largest.subpath,
    bytes: largest.bundle.min,
    smallest: smallest === null ? null : { entry: smallest.subpath, bytes: smallest.bundle.min },
  }
}

/**
 * Analyses a tarball npm serves for a published version, deterministically: the same tarball and toolchain give the same report. Files
 * are sorted by path, entries keep the manifest's order and exports are sorted by name.
 *
 * @param tarball - The bytes npm serves.
 * @returns The report, not yet checked against its bounds.
 * @throws {Error} For a tarball `npm pack` would not write, a manifest without a name or a version, or code the toolchain cannot read.
 *
 * @example Analysing a downloaded tarball
 * ```typescript
 * declare const tarball: Buffer
 *
 * (await analyseTarball(tarball)).headline // => { kind: 'min', entry: './service', bytes: 326997, smallest: { entry: '.', bytes: 715 } }
 * ```
 */
export async function analyseTarball(tarball: Buffer): Promise<SizeReport> {
  const packed = readNpmTarball(tarball)
  const byPath = createMap(packed.files.map((file) => [file.path, file] as const))
  const manifestFile = byPath.get('package.json')
  if (manifestFile === undefined) throw createError('the tarball holds no package.json')
  const manifest = parse(manifestFile.bytes.toString('utf8')) as Manifest
  if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string')
    throw createError('the manifest names no package or version')
  const classes = createMap(packed.files.map((file) => [file.path, classify(file.path, file.bytes)] as const))
  const read = (path: string): string | null =>
    (classes.get(path)?.format ?? null) === null ? null : (byPath.get(path) as PackedFile).bytes.toString('utf8')
  const flat = flattenExports(manifest.exports)
  const bundles = packed.files.filter((file) => {
    const format = classes.get(file.path)?.format
    return format === 'iife' || format === 'umd'
  })
  const reached = reach(
    flat,
    bundles.map((file) => file.path),
    read
  )
  const sorted = [...packed.files].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  const files: SizedFile[] = await eachOnCores(sorted, async (file) => {
    const kind = classes.get(file.path) as ReturnType<typeof classify>
    const loaded = reached.loaded.has(file.path) && kind.format !== null ? await loadedFile(file.bytes, kind.format, kind.minified) : null
    return {
      path: file.path,
      ...kind,
      sha256: createHash('sha256').update(file.bytes).digest('hex'),
      ...(await shippedSizes(file.bytes, kind.role === 'binary')),
      loaded,
    }
  })
  const entries: SizedEntry[] = []
  for (const entry of flat) {
    const target = importTarget(entry)
    const bundled =
      target === null || read(target.replace(/^\.\//, '')) === null ? null : await bundleEntry(target, read, manifest.sideEffects)
    entries.push({
      subpath: entry.subpath,
      conditions: entry.conditions,
      bundle: bundled?.bundle ?? null,
      exports: bundled?.exports ?? null,
    })
  }
  return {
    schema: 1,
    subject: {
      name: manifest.name,
      version: manifest.version,
      integrity: packed.integrity,
      packed: packed.packed,
      unpacked: packed.files.reduce((sum, file) => sum + file.bytes.length, 0),
      files: packed.files.length,
    },
    measuredWith: {
      format: ANALYSER_FORMAT,
      rollup: VERSION,
      terser: TERSER_VERSION,
      node: process.version,
      gzipLevel: 9,
      brotliQuality: 11,
    },
    headline: headlineOf(entries, packed.packed),
    files,
    entries,
    unfollowed: reached.unfollowed,
  }
}

/**
 * Writes a report as the text that is uploaded: canonical JSON, members sorted, no space.
 *
 * @param report - A report the analysis wrote.
 * @returns Its text.
 *
 * @example The same report always writes the same text
 * ```typescript
 * declare const report: SizeReport
 *
 * writeReport(report) === writeReport(structuredClone(report)) // => true
 * ```
 */
export function writeReport(report: SizeReport): string {
  return canonicalJson(report)
}
