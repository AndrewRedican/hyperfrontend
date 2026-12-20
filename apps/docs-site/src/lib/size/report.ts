import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * The size reports the statistics service serves, read for the size pages.
 *
 * The site installs `@hyperfrontend/*` from npm and the report's format lives
 * in a package that is never published, so the site reads the report itself:
 * it takes the members the pages draw, refuses a `schema` it does not know,
 * and ignores any member it does not know, so a newer analyser that adds one
 * never breaks a page.
 */

/** What a consumer pays for loaded code: minified, and minified compressed. */
export interface LoadedSizes {
  /** Minified. */
  readonly min: number
  /** gzip at level 9 of the minified bytes. */
  readonly minGzip: number
  /** brotli at quality 11 of the minified bytes. */
  readonly minBrotli: number
}

/** A file as the tarball holds it. */
export interface SizeFile {
  /** Its path in the package. */
  readonly path: string
  /** `own`, `shared`, `workspace`, `npm`, `types`, `docs`, `licences`, `manifest`, `binary` or `other`. */
  readonly role: string
  /** The package a bundled file belongs to, else null. */
  readonly owner: string | null
  /** `esm`, `cjs`, `iife`, `umd`, `script`, or null for a file that is no code. */
  readonly format: string | null
  /** Whether its name ends `.min.js`. */
  readonly minified: boolean
  /** Its bytes. */
  readonly raw: number
  /** gzip at level 9, or null for an executable. */
  readonly gzip: number | null
  /** brotli at quality 11, or null for an executable. */
  readonly brotli: number | null
  /** The file minified alone, where a consumer loads it. */
  readonly loaded: LoadedSizes | null
}

/** An entry or an export as a bundler takes it. */
export interface SizeBundle extends LoadedSizes {
  /** The package's files it keeps. */
  readonly files: readonly string[]
  /** The bytes rollup rendered of each kept file before minification, in the order of `files`; null in a report of format 1. */
  readonly rendered: readonly number[] | null
  /** The bare specifiers it imports and leaves external; null in a report of format 1. */
  readonly external: readonly string[] | null
}

/** One export of an entry taken alone. */
export interface SizeExport extends SizeBundle {
  /** The export's name. */
  readonly name: string
}

/** One subpath of the manifest's `exports`. */
export interface SizeEntry {
  /** The subpath, `.` for the root. */
  readonly subpath: string
  /** The subpath's targets by condition, in the manifest's order. */
  readonly conditions: readonly (readonly [string, string])[]
  /** The entry with every export kept, or null without an `import` condition. */
  readonly bundle: SizeBundle | null
  /** Each export alone, or null without an `import` condition. */
  readonly exports: readonly SizeExport[] | null
}

/** The figure a size badge shows. */
export interface SizeHeadline {
  /** `min`: the largest entry's bundle minified, the root's in a report of format 1; `packed`: the tarball, where no entry is ESM. */
  readonly kind: 'min' | 'packed'
  /** The figure, in bytes. */
  readonly bytes: number
  /** The smallest other entry whose bundle holds code, minified, in bytes; null for one figure, as every report of format 1 has. */
  readonly smallest: number | null
}

/** The toolchain a report was measured with. */
export interface SizeToolchain {
  /** The version of rollup. */
  readonly rollup: string
  /** The version of terser. */
  readonly terser: string
  /** The version of Node.js. */
  readonly node: string
}

/** One version's size analysis, as the pages draw it. */
export interface SizeReportView {
  /** The package's name. */
  readonly name: string
  /** The version. */
  readonly version: string
  /** The tarball's bytes. */
  readonly packed: number
  /** The sum of its files' bytes. */
  readonly unpacked: number
  /** How many files it holds. */
  readonly fileCount: number
  /** The analyser's format. */
  readonly format: number
  /** What it was measured with, or null where the report names none. */
  readonly toolchain: SizeToolchain | null
  /** The badge's figure. */
  readonly headline: SizeHeadline
  /** Every file. */
  readonly files: readonly SizeFile[]
  /** Every entry. */
  readonly entries: readonly SizeEntry[]
}

/** One version the service holds anything for. */
export interface SizeVersion {
  /** The version. */
  readonly version: string
  /** The analyser's format of what is held. */
  readonly format: number
  /** `verified`, `unverified`, `refused` or `failed`. */
  readonly state: string
  /** When npm published the version, or null. */
  readonly publishedAt: string | null
  /** The badge's figure, or null for a failure. */
  readonly headline: SizeHeadline | null
  /** The tarball's bytes, or null for a failure. */
  readonly packed: number | null
  /** The sum of its files' bytes, or null for a failure. */
  readonly unpacked: number | null
  /** How many files it holds, or null for a failure. */
  readonly files: number | null
}

/** The newest verified report of a package, as the index shows it. */
export interface NewestSize {
  /** The version it measured. */
  readonly version: string
  /** Its badge's figure. */
  readonly headline: SizeHeadline
}

/** A tracked package and the headline of its newest verified report. */
export interface SizeOfPackage {
  /** The package's name. */
  readonly name: string
  /** The version `latest` names, or null. */
  readonly version: string | null
  /** The newest verified report's version and headline, or null. */
  readonly size: NewestSize | null
}

/** Any JSON object, member by member. */
type Members = Readonly<Record<string, unknown>>

/**
 * Whether a value is a JSON object.
 *
 * @param value - Anything parsed
 * @returns True for an object that is no array
 */
function isMembers(value: unknown): value is Members {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * A count in bytes or files.
 *
 * @param value - A member
 * @returns The count, or null where it is no non-negative safe integer
 */
function countOf(value: unknown): number | null {
  return typeof value === 'number' && isSafeInteger(value) && value >= 0 ? value : null
}

/**
 * A text member.
 *
 * @param value - A member
 * @returns The text, or null
 */
function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/**
 * The loaded sizes of a file, an entry or an export.
 *
 * @param value - A member
 * @returns The sizes, or null where any is missing
 */
function loadedOf(value: unknown): LoadedSizes | null {
  if (!isMembers(value)) return null
  const [min, minGzip, minBrotli] = [countOf(value['min']), countOf(value['minGzip']), countOf(value['minBrotli'])]
  return min === null || minGzip === null || minBrotli === null ? null : { min, minGzip, minBrotli }
}

/**
 * A bundle of an entry or an export.
 *
 * @param value - A member
 * @returns The bundle, or null
 */
function bundleOf(value: unknown): SizeBundle | null {
  const loaded = loadedOf(value)
  if (loaded === null || !isMembers(value) || !isArray(value['files'])) return null
  const files = (value['files'] as readonly unknown[]).filter((file): file is string => typeof file === 'string')
  const rendered = isArray(value['rendered']) ? (value['rendered'] as readonly unknown[]).flatMap((bytes) => countOf(bytes) ?? []) : []
  return {
    ...loaded,
    files,
    // why: a share is drawn from rendered bytes only where every kept file has one
    rendered: files.length > 0 && rendered.length === files.length ? rendered : null,
    external: isArray(value['external'])
      ? (value['external'] as readonly unknown[]).filter((specifier): specifier is string => typeof specifier === 'string')
      : null,
  }
}

/**
 * The headline of a report or a listed version.
 *
 * @param value - A member
 * @returns The headline, or null
 */
function headlineOf(value: unknown): SizeHeadline | null {
  if (!isMembers(value)) return null
  const bytes = countOf(value['bytes'])
  const kind = value['kind']
  // why: a headline of format 1 names no smallest entry, and one that names it out of shape is drawn as the one figure it holds
  const smallest = isMembers(value['smallest']) ? countOf(value['smallest']['bytes']) : null
  return bytes !== null && (kind === 'min' || kind === 'packed') ? { kind, bytes, smallest } : null
}

/**
 * One file of a report.
 *
 * @param value - A member
 * @returns The file, or null where its path or its raw size is missing
 */
function fileOf(value: unknown): SizeFile | null {
  if (!isMembers(value)) return null
  const path = textOf(value['path'])
  const raw = countOf(value['raw'])
  if (path === null || raw === null) return null
  return {
    path,
    role: textOf(value['role']) ?? 'other',
    owner: textOf(value['owner']),
    format: textOf(value['format']),
    minified: value['minified'] === true,
    raw,
    gzip: countOf(value['gzip']),
    brotli: countOf(value['brotli']),
    loaded: loadedOf(value['loaded']),
  }
}

/**
 * One entry of a report.
 *
 * @param value - A member
 * @returns The entry, or null where its subpath is missing
 */
function entryOf(value: unknown): SizeEntry | null {
  if (!isMembers(value) || textOf(value['subpath']) === null) return null
  const exports = isArray(value['exports'])
    ? (value['exports'] as readonly unknown[]).flatMap((item) => {
        const bundle = bundleOf(item)
        const name = isMembers(item) ? textOf(item['name']) : null
        return bundle === null || name === null ? [] : [{ ...bundle, name }]
      })
    : null
  const conditions = isMembers(value['conditions'])
    ? entries(value['conditions']).flatMap(([condition, target]) => (typeof target === 'string' ? [[condition, target] as const] : []))
    : []
  return { subpath: value['subpath'] as string, conditions, bundle: bundleOf(value['bundle']), exports }
}

/**
 * The toolchain a report names.
 *
 * @param value - The report's `measuredWith`
 * @returns The three versions, or null where any is missing
 */
function toolchainOf(value: Members): SizeToolchain | null {
  const [rollup, terser, node] = [textOf(value['rollup']), textOf(value['terser']), textOf(value['node'])]
  return rollup === null || terser === null || node === null ? null : { rollup, terser, node }
}

/**
 * Reads a size report as the statistics service serves it.
 *
 * @param value - The parsed body of `GET /v1/sizes/{scope}/{name}/{version}`
 * @returns The members the pages draw, or null for a schema this site does not know or a report missing what it needs
 */
export function readSizeReport(value: unknown): SizeReportView | null {
  if (!isMembers(value) || value['schema'] !== 1 || !isMembers(value['subject']) || !isMembers(value['measuredWith'])) return null
  const subject = value['subject']
  const [name, version] = [textOf(subject['name']), textOf(subject['version'])]
  const [packed, unpacked, fileCount] = [countOf(subject['packed']), countOf(subject['unpacked']), countOf(subject['files'])]
  const format = countOf(value['measuredWith']['format'])
  const headline = headlineOf(value['headline'])
  if (
    name === null ||
    version === null ||
    packed === null ||
    unpacked === null ||
    fileCount === null ||
    format === null ||
    headline === null
  )
    return null
  const files = isArray(value['files']) ? (value['files'] as readonly unknown[]).flatMap((item) => fileOf(item) ?? []) : []
  const listed = isArray(value['entries']) ? (value['entries'] as readonly unknown[]).flatMap((item) => entryOf(item) ?? []) : []
  return {
    name,
    version,
    packed,
    unpacked,
    fileCount,
    format,
    toolchain: toolchainOf(value['measuredWith']),
    headline,
    files,
    entries: listed,
  }
}

/**
 * Reads the versions the statistics service holds a measurement of.
 *
 * @param value - The parsed body of `GET /v1/sizes/{scope}/{name}`
 * @returns The versions, newest first as served, or null for a schema this site does not know
 */
export function readSizeVersions(value: unknown): SizeVersion[] | null {
  if (!isMembers(value) || value['schema'] !== 1 || !isArray(value['versions'])) return null
  return (value['versions'] as readonly unknown[]).flatMap((item) => {
    if (!isMembers(item)) return []
    const [version, format, state] = [textOf(item['version']), countOf(item['format']), textOf(item['state'])]
    if (version === null || format === null || state === null) return []
    const figures = {
      headline: headlineOf(item['headline']),
      packed: countOf(item['packed']),
      unpacked: countOf(item['unpacked']),
      files: countOf(item['files']),
    }
    return [{ version, format, state, publishedAt: textOf(item['publishedAt']), ...figures }]
  })
}

/**
 * Reads every tracked package's newest verified headline.
 *
 * @param value - The parsed body of `GET /v1/packages`
 * @returns The packages in the service's order, or null for a schema this site does not know
 */
export function readSizePackages(value: unknown): SizeOfPackage[] | null {
  if (!isMembers(value) || value['schema'] !== 1 || !isArray(value['packages'])) return null
  return (value['packages'] as readonly unknown[]).flatMap((item) => {
    const name = isMembers(item) ? textOf(item['package']) : null
    if (!isMembers(item) || name === null) return []
    const size = isMembers(item['size']) ? item['size'] : null
    const sizeVersion = size === null ? null : textOf(size['version'])
    const headline = size === null ? null : headlineOf(size['headline'])
    return [
      {
        name,
        version: textOf(item['version']),
        size: sizeVersion === null || headline === null ? null : { version: sizeVersion, headline },
      },
    ]
  })
}
