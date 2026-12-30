import type { Badge, Theme } from './draw'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { drawBadge } from './draw'
import { coverageGround, formatBytes, formatCount, formatCoverage } from './format'

/** What a build badge shows: a run passed, failed, or nothing is known. */
export type BuildStatus = 'passing' | 'failing' | 'unknown'

/** Lines a run executed of the lines there are. */
export interface LineCount {
  /** The lines executed. */
  readonly covered: number
  /** The lines there are. */
  readonly total: number
}

/** The figure a size badge shows: the entries' bundles minified, smallest to largest, or the packed size where no entry is ESM. */
export interface SizeHeadline {
  /** Which figure it is. */
  readonly kind: 'min' | 'packed'
  /** The figure, in bytes: the largest entry's bundle minified, or the packed size. */
  readonly bytes: number
  /** The smallest other entry's bundle minified, in bytes, which the badge shows the figure from; null for one figure. */
  readonly smallest: number | null
}

// ref: the grounds shared by several badges, shields' lightgrey, brightgreen and blue as its badge-maker 6.0.0 draws them
const GREY = '#939393'
const GREEN = '#4b0'
const BLUE = '#007ec6'
const BLUES: Readonly<Record<Theme, string>> = { plain: BLUE, dark: '#7db8ff' }

// note: the shapes a value from outside must have before it is drawn
const VERSION_CORE = /^\d{1,9}\.\d{1,9}\.\d{1,9}/
const VERSION_SUFFIX = /^[-+][0-9A-Za-z.+-]{1,128}$/
const LICENSE = /^[A-Za-z0-9.+() -]{1,40}$/
const NODE_RANGE = /^[0-9xX*.<>=~^|& -]{1,40}$/

// note: what a value that fails its shape is drawn as
const INVALID = 'invalid'

/**
 * The value and ground of a count from outside: the count as shields writes it, `pending` where it is not known yet, `invalid` where it is
 * not a non-negative safe integer.
 *
 * @param count - The count, or null.
 * @param ground - The ground of a count in shape.
 * @returns The value and its ground.
 */
function countPart(count: number | null, ground: string): Pick<Badge, 'value' | 'ground'> {
  if (count === null) return { value: 'pending', ground: GREY }
  return isSafeInteger(count) && count >= 0 ? { value: formatCount(count), ground } : { value: INVALID, ground: GREY }
}

/**
 * The value and ground of a text from outside: the text where it has its shape, `pending` where it is not known yet, `invalid` otherwise.
 *
 * @param text - The text, or null.
 * @param shape - Whether a text has the shape it must have.
 * @param ground - The ground of a text in shape.
 * @returns The value and its ground.
 */
function textPart(text: string | null, shape: (text: string) => boolean, ground: string): Pick<Badge, 'value' | 'ground'> {
  if (text === null) return { value: 'pending', ground: GREY }
  return shape(text) ? { value: text, ground } : { value: INVALID, ground: GREY }
}

/**
 * Tells whether a text has a version's shape: three numbers joined by dots, then an optional prerelease or build part.
 *
 * @param text - A version as npm wrote it.
 * @returns Whether it may be drawn as a version.
 */
function isVersion(text: string): boolean {
  const core = VERSION_CORE.exec(text)?.[0]
  if (core === undefined) return false
  return core.length === text.length || VERSION_SUFFIX.test(text.slice(core.length))
}

/**
 * Draws a project's build badge, with GitHub's mark: `passing` on green, `failing` on red, `no status` on grey.
 *
 * @param status - The project's status.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example The badge of a project nothing ran
 * ```typescript
 * buildBadge('unknown', 'plain').includes('<title>build: no status</title>') // => true
 * ```
 */
export function buildBadge(status: BuildStatus, theme: Theme): string {
  const parts: Readonly<Record<BuildStatus, Pick<Badge, 'value' | 'ground'>>> = {
    passing: { value: 'passing', ground: GREEN },
    failing: { value: 'failing', ground: '#dd4343' },
    unknown: { value: 'no status', ground: GREY },
  }
  return drawBadge({ label: 'build', mark: 'github', ...parts[status] }, theme)
}

/**
 * Draws a coverage badge: the lines covered, floored to one decimal, on a ground by band; `no data` where nothing is held or no line was
 * found, since a share of nothing is not complete coverage.
 *
 * @param lines - The lines covered and found, or null.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example A project with no line found
 * ```typescript
 * coverageBadge({ covered: 0, total: 0 }, 'plain').includes('<title>coverage: no data</title>') // => true
 * ```
 */
export function coverageBadge(lines: LineCount | null, theme: Theme): string {
  const part =
    lines === null || lines.total === 0
      ? { value: 'no data', ground: GREY }
      : { value: formatCoverage(lines.covered, lines.total), ground: coverageGround(lines.covered, lines.total) }
  return drawBadge({ label: 'coverage', mark: null, ...part }, theme)
}

/**
 * Draws a package's version badge: `npm` and the version on blue; in the dark look the package's name with npm's mark as the label.
 *
 * @param name - The package's name, from the service's own settings.
 * @param version - The version npm holds, or null while none is known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example The root README's version badge
 * ```typescript
 * versionBadge('@hyperfrontend/features', '0.14.3', 'dark').includes('@hyperfrontend/features: v0.14.3') // => true
 * ```
 */
export function versionBadge(name: string, version: string | null, theme: Theme): string {
  const part = textPart(version, isVersion, BLUES[theme])
  const value = part.ground === GREY ? part.value : `v${part.value}`
  return drawBadge(theme === 'dark' ? { label: name, mark: 'npm', ...part, value } : { label: 'npm', mark: null, ...part, value }, theme)
}

/**
 * Draws a package's monthly downloads badge: the last 30 counted days, as shields writes a count, on green.
 *
 * @param count - The downloads, or null while none are known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example A month of downloads
 * ```typescript
 * downloadsBadge(1200, 'plain').includes('<title>downloads: 1.2k/month</title>') // => true
 * ```
 */
export function downloadsBadge(count: number | null, theme: Theme): string {
  const part = countPart(count, GREEN)
  const value = part.ground === GREEN ? `${part.value}/month` : part.value
  return drawBadge({ label: 'downloads', mark: null, ...part, value }, theme)
}

/**
 * Draws a licence badge, of a package or of the repository, on blue.
 *
 * @param license - The licence's identifier, or null while none is known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example The MIT licence
 * ```typescript
 * licenseBadge('MIT', 'plain').includes('<title>license: MIT</title>') // => true
 * ```
 */
export function licenseBadge(license: string | null, theme: Theme): string {
  return drawBadge({ label: 'license', mark: null, ...textPart(license, (text) => LICENSE.test(text), BLUES[theme]) }, theme)
}

/**
 * Draws a package's Node.js floor badge, with Node.js's mark, on green.
 *
 * @param range - The manifest's `engines.node`, or null while none is known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example A floor of Node.js 18
 * ```typescript
 * nodeBadge('>=18.0.0', 'plain').includes('<title>node: &gt;=18.0.0</title>') // => true
 * ```
 */
export function nodeBadge(range: string | null, theme: Theme): string {
  return drawBadge({ label: 'node', mark: 'node', ...textPart(range, (text) => NODE_RANGE.test(text), GREEN) }, theme)
}

/**
 * Draws a package's tree-shakeable badge: a check mark on green where its manifest declares `sideEffects: false`, `no` on grey otherwise.
 *
 * @param sideEffectsFree - Whether the manifest declares no side effects, or null while it is not known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example A package that declares no side effects
 * ```typescript
 * treeShakingBadge(true, 'plain').includes('<title>tree shakeable: ✓</title>') // => true
 * ```
 */
export function treeShakingBadge(sideEffectsFree: boolean | null, theme: Theme): string {
  let part: Pick<Badge, 'value' | 'ground'> = { value: 'pending', ground: GREY }
  if (sideEffectsFree !== null) part = sideEffectsFree ? { value: '✓', ground: GREEN } : { value: 'no', ground: GREY }
  return drawBadge({ label: 'tree shakeable', mark: null, ...part }, theme)
}

/**
 * Draws a package's isomorphic badge: a check mark on green for a package that gives the same API on more than one platform, each
 * from an implementation of its own; `no` on grey otherwise.
 *
 * @param isomorphic - Whether the package is isomorphic, or null while it is not known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example An isomorphic package
 * ```typescript
 * isomorphicBadge(true, 'plain').includes('<title>isomorphic: ✓</title>') // => true
 * ```
 */
export function isomorphicBadge(isomorphic: boolean | null, theme: Theme): string {
  let part: Pick<Badge, 'value' | 'ground'> = { value: 'pending', ground: GREY }
  if (isomorphic !== null) part = isomorphic ? { value: '✓', ground: GREEN } : { value: 'no', ground: GREY }
  return drawBadge({ label: 'isomorphic', mark: null, ...part }, theme)
}

/**
 * Draws a package's size badge: the entries' bundles minified, labelled `size`, as one figure or as the smallest to the largest joined
 * by an en dash, or the packed size, labelled `packed`, in decimal units, on blue.
 *
 * @param headline - The figure, or null while no verified report is held.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example One entry, and several
 * ```typescript
 * sizeBadge({ kind: 'min', bytes: 52418, smallest: null }, 'plain').includes('<title>size: 52.4 kB</title>') // => true
 * sizeBadge({ kind: 'min', bytes: 326997, smallest: 715 }, 'plain').includes('<title>size: 715 B–327 kB</title>') // => true
 * ```
 */
export function sizeBadge(headline: SizeHeadline | null, theme: Theme): string {
  if (headline === null) return drawBadge({ label: 'size', value: 'pending', ground: GREY, mark: null }, theme)
  const label = headline.kind === 'min' ? 'size' : 'packed'
  const figures = headline.smallest === null ? [headline.bytes] : [headline.smallest, headline.bytes]
  const part = figures.every((bytes) => isSafeInteger(bytes) && bytes >= 0)
    ? { value: figures.map(formatBytes).join('–'), ground: BLUE }
    : { value: INVALID, ground: GREY }
  return drawBadge({ label, mark: null, ...part }, theme)
}

/**
 * Draws a package's unpacked size badge: the sum of the sizes of the files its tarball holds, which is what an install writes to disk
 * for the package itself, in decimal units, on blue.
 *
 * @param bytes - The unpacked size in bytes, or null while no verified report is held.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example A package of a megabyte and a half
 * ```typescript
 * unpackedBadge(1_532_774, 'plain').includes('<title>unpacked: 1.53 MB</title>') // => true
 * ```
 */
export function unpackedBadge(bytes: number | null, theme: Theme): string {
  let part: Pick<Badge, 'value' | 'ground'> = { value: 'pending', ground: GREY }
  if (bytes !== null)
    part = isSafeInteger(bytes) && bytes >= 0 ? { value: formatBytes(bytes), ground: BLUE } : { value: INVALID, ground: GREY }
  return drawBadge({ label: 'unpacked', mark: null, ...part }, theme)
}

/**
 * Draws the repository's stars badge, on blue.
 *
 * @param count - The stars, or null while none are known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example Twelve stars
 * ```typescript
 * starsBadge(12, 'plain').includes('<title>stars: 12</title>') // => true
 * ```
 */
export function starsBadge(count: number | null, theme: Theme): string {
  return drawBadge({ label: 'stars', mark: null, ...countPart(count, BLUE) }, theme)
}

/**
 * Draws the repository's contributors badge, on orange.
 *
 * @param count - The contributors `.all-contributorsrc` lists, or null while none are known.
 * @param theme - The look.
 * @returns The image, as SVG text.
 *
 * @example Four contributors
 * ```typescript
 * contributorsBadge(4, 'plain').includes('<title>all contributors: 4</title>') // => true
 * ```
 */
export function contributorsBadge(count: number | null, theme: Theme): string {
  return drawBadge({ label: 'all contributors', mark: null, ...countPart(count, '#ee8449') }, theme)
}
