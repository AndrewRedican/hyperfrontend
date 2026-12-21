import type { Heat } from '../changes'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { escapeHtml } from '../html'
import { nameMark } from '../touchmark'

/** A repository as every page about it names it. */
export interface RepositoryNames {
  /** Its path below the origin, with its leading slash: `/acme/widgets`. */
  readonly base: string
  /** Its namespace. */
  readonly namespace: string
  /** Its name. */
  readonly name: string
}

/**
 * Writes the address of a page about a revision: the repository, the route's word, the revision and the path, every segment encoded, so
 * a name or a path holding `#`, `?` or `%` reads back as what it is.
 *
 * @param base - The repository's path below the origin.
 * @param word - The route's word: `tree`, `blob`, `raw` or `commits`.
 * @param revision - A commit id, `HEAD`, or a branch's or tag's name, whose slashes stay slashes.
 * @param path - The path's segments, none for the root.
 * @returns The address, escaped for an attribute.
 *
 * @example A file on a branch whose name holds a slash
 * ```typescript
 * addressOf('/acme/widgets', 'blob', 'feature/pages', ['docs', 'first steps.md'])
 * // => '/acme/widgets/blob/feature/pages/docs/first%20steps.md'
 * ```
 */
export function addressOf(base: string, word: string, revision: string, path: readonly string[]): string {
  return escapeHtml(plainAddress(base, word, revision, path))
}

/**
 * Writes the address of a page about a revision as a header or a canonical link holds it: every segment encoded, nothing escaped.
 *
 * @param base - The repository's path below the origin.
 * @param word - The route's word.
 * @param revision - A commit id or a branch's or tag's name, whose slashes stay slashes.
 * @param path - The path's segments, none for the root.
 * @returns What follows the origin, starting with a slash.
 *
 * @example A directory on a branch
 * ```typescript
 * plainAddress('/acme/widgets', 'tree', 'main', ['docs']) // => '/acme/widgets/tree/main/docs'
 * ```
 */
export function plainAddress(base: string, word: string, revision: string, path: readonly string[]): string {
  return [base, word, ...[...revision.split('/'), ...path].map((segment) => encodeURIComponent(segment))].join('/')
}

// note: The first and the last second of the years 0 to 9999, which a time in UTC writes with four digits.
const FIRST_DATED = -62167219200
const LAST_DATED = 253402300799

/**
 * Writes a time as a person reads it.
 *
 * @param seconds - Seconds since the epoch, or `null` for a time nobody recorded.
 * @returns The date and time in UTC, to the minute; the empty text for none; the seconds themselves for a time outside the years 0 to
 * 9999, which Git takes from whoever wrote the commit or the tag.
 *
 * @example A commit's time
 * ```typescript
 * when(1796774400) // => '2026-12-09 00:00 UTC'
 * ```
 */
export function when(seconds: number | null): string {
  if (seconds === null) return ''
  // why: a date has four digits of year only from 0 to 9999, and a time past what a date holds throws, which would make every page of that history fail
  if (seconds < FIRST_DATED || seconds > LAST_DATED) return `${seconds} s after the epoch`
  return `${createDate(seconds * 1000)
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ')} UTC`
}

/**
 * Writes a line a page says about what it shows or leaves out.
 *
 * @param html - The line, already escaped.
 * @returns The line as a paragraph of the class `note`.
 *
 * @example A directory cut at its bound
 * ```typescript
 * note('This directory holds more entries than the 5,000 shown.')
 * // => '<p class="note">This directory holds more entries than the 5,000 shown.</p>'
 * ```
 */
export function note(html: string): string {
  return `<p class="note">${html}</p>`
}

/**
 * Says how long ago a time was, for a reader who wants to know how fresh something is and not its date.
 *
 * @param seconds - The time, in seconds since the epoch.
 * @param now - The present, in milliseconds.
 * @returns `just now`, minutes, hours or days ago, and the date in UTC for a time 30 days back or more, or one that is yet to come.
 *
 * @example A commit of three hours ago
 * ```typescript
 * ago(1796763600, 1796774400000) // => '3 hours ago'
 * ```
 */
export function ago(seconds: number, now: number): string {
  const past = floor(now / 1000) - seconds
  const count = (size: number, unit: string): string => `${floor(past / size)} ${unit}${floor(past / size) === 1 ? '' : 's'} ago`
  if (past < 0 || past >= 2592000) return when(seconds).slice(0, 10)
  if (past < 60) return 'just now'
  return past < 3600 ? count(60, 'minute') : past < 86400 ? count(3600, 'hour') : count(86400, 'day')
}

/**
 * Writes a time as how long ago it was, with the time itself for a machine and for a pointer that rests on it.
 *
 * @param seconds - Seconds since the epoch; a time outside the years 0 to 9999 is written as `when` writes it.
 * @param now - The present, in milliseconds.
 * @returns A `time` element, or plain text for a time no date holds.
 *
 * @example A commit of three hours ago
 * ```typescript
 * timeOf(1796763600, 1796774400000)
 * // => '<time datetime="2026-12-08T21:00:00.000Z" title="2026-12-08 21:00 UTC">3 hours ago</time>'
 * ```
 */
export function timeOf(seconds: number, now: number): string {
  if (seconds < FIRST_DATED || seconds > LAST_DATED) return when(seconds)
  return `<time datetime="${createDate(seconds * 1000).toISOString()}" title="${when(seconds)}">${ago(seconds, now)}</time>`
}

/**
 * Writes a size as a person reads it.
 *
 * @param bytes - How many bytes the file holds.
 * @returns Bytes below 1,000, then kB and MB to one decimal.
 *
 * @example A size past a thousand bytes
 * ```typescript
 * sizeOf(15360) // => '15.4 kB'
 * ```
 */
export function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  return bytes < 1000000 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1000000).toFixed(1)} MB`
}

/**
 * Writes the author of a commit: the mark of the name, in outline since a name in a commit is no identity, and the name.
 *
 * @param name - The author's name as the commit holds it.
 * @returns The mark and the name.
 *
 * @example A name with its outline mark
 * ```typescript
 * authorOf('Ada Okafor') // => '<span class="who"><svg class="tm tm-name" …></svg><span>Ada Okafor</span></span>'
 * ```
 */
export function authorOf(name: string): string {
  return `<span class="who">${nameMark(name)}<span>${escapeHtml(name)}</span></span>`
}

/**
 * Writes the mark of an entry the latest changeset touched: a solid one in three strengths for a file, a hollow one for a directory that
 * holds such a file, and nothing for anything else.
 *
 * @param heat - How strongly the entry is marked.
 * @returns The mark, which says what it means to a reader of the page aloud.
 *
 * @example The strongest mark
 * ```typescript
 * heatMark(3) // => '<span class="heat heat-3" role="img" aria-label="Changed in the latest changeset" title="Changed in the latest changeset"></span>'
 * ```
 */
export function heatMark(heat: Heat): string {
  if (heat === 'none') return ''
  const says = heat === 'in' ? 'Holds what the latest changeset changed' : 'Changed in the latest changeset'
  return `<span class="heat heat-${heat}" role="img" aria-label="${says}" title="${says}"></span>`
}

/**
 * Writes the count of lines a change added and removed.
 *
 * @param added - The lines added, or `null` for a binary file.
 * @param removed - The lines removed, or `null` for a binary file.
 * @returns The two counts with their signs, or `binary`.
 *
 * @example Lines added and removed
 * ```typescript
 * countsOf(13, 5) // => '<span class="plus">+13</span> <span class="minus">−5</span>'
 * ```
 */
export function countsOf(added: number | null, removed: number | null): string {
  return added === null || removed === null ? 'binary' : `<span class="plus">+${added}</span> <span class="minus">−${removed}</span>`
}
