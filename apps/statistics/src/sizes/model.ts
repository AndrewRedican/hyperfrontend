import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/** The collection a version's size entry is kept in, one document a version under `<package>/<version>`. */
export const SIZES = 'sizes'

/** One entry's bundle minified, as a headline names it. */
export type StoredHeadlineEntry = {
  /** The subpath. */
  readonly entry: string
  /** The bundle minified, in bytes. */
  readonly bytes: number
}

/** The figure a size badge shows, as a report wrote it. */
export type StoredHeadline = {
  /** `min`: the largest entry's bundle minified, the root's in a report of format 1; `packed`: the tarball, where no entry is ESM. */
  readonly kind: 'min' | 'packed'
  /** The subpath the figure is of; null for the packed size. */
  readonly entry: string | null
  /** The figure, in bytes. */
  readonly bytes: number
  /** The smallest other entry whose bundle holds code, or null; absent from a report of format 1, which names one entry alone. */
  readonly smallest?: StoredHeadlineEntry | null
}

/** Where a version's entry stands: a report npm's tarball confirmed, one npm does not know yet, one npm's tarball contradicts, or a failure. */
export type SizeState = 'verified' | 'unverified' | 'refused' | 'failed'

/** What npm says of the version's tarball, kept beside the analyser's own figures. */
export type NpmFigures = {
  /** npm's `dist.unpackedSize`, or null where npm gives none. */
  readonly unpackedSize: number | null
  /** npm's `dist.fileCount`, or null where npm gives none. */
  readonly fileCount: number | null
}

/** What statistics holds for one version of a package: a report or a failure record, by the analyser's format. */
export type SizeEntry = {
  /** The analyser's format of the report or the failure. */
  readonly format: number
  /** Where it stands. */
  readonly state: SizeState
  /** The SHA-256 of the report's bytes, the name of its blob; null for a failure. */
  readonly blob: string | null
  /** The tarball the report measured, as npm writes its integrity; null for a failure. */
  readonly integrity: string | null
  /** The figure the size badge shows; null for a failure. */
  readonly headline: StoredHeadline | null
  /** The bytes of the tarball; null for a failure. */
  readonly packed: number | null
  /** The sum of the sizes of the tarball's files; null for a failure. */
  readonly unpacked: number | null
  /** How many files the tarball holds; null for a failure. */
  readonly files: number | null
  /** What npm says of the tarball, once a verification has read it; null before. */
  readonly npm: NpmFigures | null
  /** Why the analyser cannot measure the version; null for a report. */
  readonly reason: string | null
  /** What failed, at most 512 visible characters; null for a report. */
  readonly detail: string | null
  /** When the entry was written, as an ISO timestamp. */
  readonly receivedAt: string
}

/** One version as `GET /v1/sizes/{scope}/{name}` lists it. */
export interface ListedSize {
  /** The version. */
  readonly version: string
  /** The analyser's format. */
  readonly format: number
  /** Where it stands. */
  readonly state: SizeState
  /** Why the analyser cannot measure it, for a failure. */
  readonly reason: string | null
  /** When npm says the version was published, where the facts hold it. */
  readonly publishedAt: string | null
  /** The figure the size badge shows. */
  readonly headline: StoredHeadline | null
  /** The bytes of the tarball. */
  readonly packed: number | null
  /** The sum of the sizes of the tarball's files. */
  readonly unpacked: number | null
  /** How many files the tarball holds. */
  readonly files: number | null
  /** What npm says of the tarball. */
  readonly npm: NpmFigures | null
}

// note: the three numbers of a version, and a prerelease or build identifier list
const CORE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/
const IDENTIFIERS = /^[0-9A-Za-z.-]{1,64}$/

/** A version read into the parts its order is decided by. */
interface ParsedVersion {
  /** The three numbers. */
  readonly core: readonly [number, number, number]
  /** The prerelease's identifiers, or null for a release. */
  readonly prerelease: readonly string[] | null
}

/**
 * Reads a version as npm writes one: three numbers, then an optional prerelease after `-` and an optional build after `+`.
 *
 * @param text - What a path or a stored id names as a version.
 * @returns Its parts, or null for a text of another shape.
 */
function parseVersion(text: string): ParsedVersion | null {
  const plus = text.indexOf('+')
  const build = plus === -1 ? null : text.slice(plus + 1)
  const head = plus === -1 ? text : text.slice(0, plus)
  const dash = head.indexOf('-')
  const prerelease = dash === -1 ? null : head.slice(dash + 1)
  const core = CORE.exec(dash === -1 ? head : head.slice(0, dash))
  const shaped = (part: string | null): boolean => part === null || IDENTIFIERS.test(part)
  if (core === null || !shaped(prerelease) || !shaped(build)) return null
  return {
    core: [parseInt(core[1] as string, 10), parseInt(core[2] as string, 10), parseInt(core[3] as string, 10)],
    prerelease: prerelease === null ? null : prerelease.split('.'),
  }
}

/**
 * Tells whether a text is a version statistics keeps entries under.
 *
 * @param text - A version from a path.
 * @returns Whether it is three numbers, an optional prerelease and an optional build.
 *
 * @example
 * ```typescript
 * isVersion('3.0.6') // => true
 * isVersion('3.0.6-next.1+abc') // => true
 * isVersion('latest') // => false
 * ```
 */
export function isVersion(text: string): boolean {
  return parseVersion(text) !== null
}

/**
 * Compares two prerelease identifiers as semver orders them: numbers by value and below text, text by code unit.
 *
 * @param left - One identifier.
 * @param right - The other.
 * @returns Negative, zero or positive.
 */
function compareIdentifier(left: string, right: string): number {
  const leftNumeric = /^\d+$/.test(left)
  const rightNumeric = /^\d+$/.test(right)
  if (leftNumeric && rightNumeric) return parseInt(left, 10) - parseInt(right, 10)
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1
  if (left === right) return 0
  return left < right ? -1 : 1
}

/**
 * Compares two versions by semver's precedence: the three numbers, then a version with a prerelease below one without, then the
 * prerelease's identifiers in turn. The build is ignored.
 *
 * @param left - One version, of the shape {@link isVersion} accepts.
 * @param right - The other.
 * @returns Negative where `left` precedes `right`, positive where it follows, zero where they are equal.
 *
 * @example
 * ```typescript
 * ['1.0.0', '1.0.0-rc.1', '1.10.0'].sort(compareVersions) // => ['1.0.0-rc.1', '1.0.0', '1.10.0']
 * ```
 */
export function compareVersions(left: string, right: string): number {
  const one = parseVersion(left) as ParsedVersion
  const other = parseVersion(right) as ParsedVersion
  for (let index = 0; index < 3; index += 1) {
    const difference = (one.core[index] as number) - (other.core[index] as number)
    if (difference !== 0) return difference
  }
  if (one.prerelease === null || other.prerelease === null) return (one.prerelease === null ? 1 : 0) - (other.prerelease === null ? 1 : 0)
  for (let index = 0; index < one.prerelease.length && index < other.prerelease.length; index += 1) {
    const difference = compareIdentifier(one.prerelease[index] as string, other.prerelease[index] as string)
    if (difference !== 0) return difference
  }
  return one.prerelease.length - other.prerelease.length
}

/**
 * The versions of a package's entries, newest first.
 *
 * @param entries - The package's entries, by version.
 * @returns Each version with its entry.
 *
 * @example
 * ```typescript
 * newestFirst(held.get('@hyperfrontend/nexus')).map(([version]) => version) // => ['3.0.6', '3.0.5']
 * ```
 */
export function newestFirst(entries: ReadonlyMap<string, SizeEntry> | undefined): [string, SizeEntry][] {
  return [...(entries ?? [])].sort(([left], [right]) => compareVersions(right, left))
}

/** A package's newest verified report, as the size badge and the package list show it. */
export interface NewestSize {
  /** The version. */
  readonly version: string
  /** The analyser's format of its report. */
  readonly format: number
  /** The figure the size badge shows. */
  readonly headline: StoredHeadline
}

/**
 * The newest version of a package that has a verified report.
 *
 * @param entries - The package's entries, by version.
 * @returns The version, its format and its headline, or null where no report is verified.
 *
 * @example
 * ```typescript
 * newestVerified(held.get('@hyperfrontend/nexus'))?.headline.bytes // => 52418
 * ```
 */
export function newestVerified(entries: ReadonlyMap<string, SizeEntry> | undefined): NewestSize | null {
  const found = newestFirst(entries).find(([, entry]) => entry.state === 'verified')
  return found === undefined ? null : { version: found[0], format: found[1].format, headline: found[1].headline as StoredHeadline }
}

/**
 * The unpacked size of the newest version of a package that has a verified report: the sum of the sizes of its tarball's files.
 *
 * @param entries - The package's entries, by version.
 * @returns The size in bytes, or null where no report is verified.
 *
 * @example
 * ```typescript
 * newestUnpacked(held.get('@hyperfrontend/nexus')) // => 971080
 * ```
 */
export function newestUnpacked(entries: ReadonlyMap<string, SizeEntry> | undefined): number | null {
  return newestFirst(entries).find(([, entry]) => entry.state === 'verified')?.[1].unpacked ?? null
}
