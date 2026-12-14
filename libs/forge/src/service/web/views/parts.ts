import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { escapeHtml } from '../html'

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
  return escapeHtml([base, word, ...[...revision.split('/'), ...path].map((segment) => encodeURIComponent(segment))].join('/'))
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
 * Writes the head of every page about a repository: its path as the heading, and the links to its files, commits, branches and tags.
 *
 * @param names - Its path below the origin, and the two parts of the path.
 * @returns The heading and the links.
 *
 * @example The head of a repository's pages
 * ```typescript
 * repositoryHead({ base: '/acme/widgets', namespace: 'acme', name: 'widgets' })
 * // => '<h1 class="repository"><a href="/acme">acme</a>/<a href="/acme/widgets">widgets</a></h1><nav class="repository">…</nav>'
 * ```
 */
export function repositoryHead(names: RepositoryNames): string {
  const base = escapeHtml(names.base)
  return [
    `<h1 class="repository"><a href="/${escapeHtml(names.namespace)}">${escapeHtml(names.namespace)}</a>/<a href="${base}">${escapeHtml(names.name)}</a></h1>`,
    `<nav class="repository"><a href="${base}">Files</a> <a href="${base}/commits/HEAD">Commits</a> <a href="${base}/branches">Branches</a> <a href="${base}/tags">Tags</a></nav>`,
  ].join('\n')
}
