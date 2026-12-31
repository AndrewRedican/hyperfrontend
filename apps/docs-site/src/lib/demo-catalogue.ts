/**
 * What the demos catalogue shows for a search, and where its links lead.
 *
 * @module lib/demo-catalogue
 */

import type { DemoCapability, DemoManifestEntry } from './demo-manifest'
import { keys, objectHasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { CAPABILITY_LABELS, demoHref, isLiveDemo } from './demo-manifest'

/** A visitor's narrowing of the catalogue. */
export interface DemoFilter {
  /** Free text, matched word by word against what the catalogue says about each demo. */
  query: string
  /** The capability a demo must show; absent shows every demo. */
  shows?: DemoCapability
}

/** The catalogue's shelves for one filter. */
export interface CatalogueShelves {
  /** The featured live demo, when it survives the filter. */
  featured?: DemoManifestEntry
  /** Every other live demo that survives, in manifest order. */
  live: DemoManifestEntry[]
  /** Demos in planning that survive, in manifest order. */
  planned: DemoManifestEntry[]
}

/** The live demos either side of one. */
export interface LiveNeighbours {
  /** The live demo before it, wrapping round from the first to the last. */
  previous?: DemoManifestEntry
  /** The live demo after it, wrapping round from the last to the first. */
  next?: DemoManifestEntry
}

/** The query-string keys a filtered catalogue is addressed by. */
const QUERY_KEY = 'q'
const SHOWS_KEY = 'shows'

/**
 * Everything a search can find a demo by: its words, its frameworks, and its capabilities by name.
 *
 * @param entry - The demo to index.
 * @returns Lowercase searchable text.
 */
function searchableText(entry: DemoManifestEntry): string {
  return [
    entry.slug,
    entry.title,
    entry.summary,
    entry.description,
    entry.stack,
    ...entry.frameworks,
    ...entry.shows.map((key) => CAPABILITY_LABELS[key]),
  ]
    .join(' ')
    .toLowerCase()
}

/**
 * Whether a demo survives a filter: it shows the chosen capability, and every word of the query appears somewhere in what the catalogue says about it.
 *
 * @param entry - The demo to test.
 * @param filter - The visitor's narrowing.
 * @returns `true` when the demo is shown.
 * @example
 * ```typescript
 * matchesDemo(koiPond, { query: 'svelte' }) // true: a fish is written in Svelte
 * matchesDemo(clock, { query: '', shows: 'composition' }) // false
 * ```
 */
export function matchesDemo(entry: DemoManifestEntry, filter: DemoFilter): boolean {
  if (filter.shows !== undefined && !entry.shows.includes(filter.shows)) return false
  const text = searchableText(entry)
  return filter.query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word))
}

/**
 * Sorts the demos that survive a filter onto the catalogue's shelves.
 *
 * @param entries - The manifest, in order.
 * @param filter - The visitor's narrowing.
 * @returns The featured demo, the other live demos, and the planned ones.
 */
export function catalogueShelves(entries: readonly DemoManifestEntry[], filter: DemoFilter): CatalogueShelves {
  const shown = entries.filter((entry) => matchesDemo(entry, filter))
  const featured = shown.find((entry) => entry.featured === true && isLiveDemo(entry))
  return {
    ...(featured ? { featured } : {}),
    live: shown.filter((entry) => isLiveDemo(entry) && entry !== featured),
    planned: shown.filter((entry) => !isLiveDemo(entry)),
  }
}

/**
 * The capabilities at least one demo shows, in the order the labels list them, so no filter can come up empty.
 *
 * @param entries - The manifest.
 * @returns The capabilities to offer as filters.
 */
export function offeredCapabilities(entries: readonly DemoManifestEntry[]): DemoCapability[] {
  return (keys(CAPABILITY_LABELS) as DemoCapability[]).filter((key) => entries.some((entry) => entry.shows.includes(key)))
}

/**
 * Reads a filter from a catalogue address's query string; an unknown capability is ignored rather than showing nothing.
 *
 * @param search - The address's query string, with or without its `?`.
 * @returns The filter it names.
 */
export function readFilter(search: string): DemoFilter {
  const params = createURLSearchParams(search)
  const shows = params.get(SHOWS_KEY)
  return {
    query: params.get(QUERY_KEY) ?? '',
    ...(shows !== null && objectHasOwn(CAPABILITY_LABELS, shows) ? { shows: shows as DemoCapability } : {}),
  }
}

/**
 * Writes a filter as a query string, so a narrowed catalogue can be linked; the unfiltered catalogue has none.
 *
 * @param filter - The visitor's narrowing.
 * @returns The query string with its `?`, or an empty string.
 */
export function writeFilter(filter: DemoFilter): string {
  const params = createURLSearchParams()
  const query = filter.query.trim()
  if (query !== '') params.set(QUERY_KEY, query)
  if (filter.shows !== undefined) params.set(SHOWS_KEY, filter.shows)
  const written = params.toString()
  return written === '' ? '' : `?${written}`
}

/**
 * Where an old `/demos/#<slug>` link, from when every demo lived in one carousel, now leads: a live demo's own page.
 *
 * @param entries - The manifest.
 * @param hash - The fragment, with or without its `#`.
 * @returns The live demo's page, or null when the fragment names no live demo and the catalogue card answers it.
 */
export function legacyHashTarget(entries: readonly DemoManifestEntry[], hash: string): string | null {
  let slug: string
  try {
    slug = decodeURIComponent(hash.startsWith('#') ? hash.slice(1) : hash)
  } catch {
    return null
  }
  const entry = entries.find((candidate) => candidate.slug === slug)
  return entry !== undefined && isLiveDemo(entry) ? demoHref(entry) : null
}

/**
 * The live demos either side of one, wrapping around, for the onward links on a demo's page.
 *
 * @param entries - The manifest.
 * @param slug - The live demo being shown.
 * @returns The previous and next live demos; both absent when it is the only one.
 */
export function liveNeighbours(entries: readonly DemoManifestEntry[], slug: string): LiveNeighbours {
  const live = entries.filter(isLiveDemo)
  const index = live.findIndex((entry) => entry.slug === slug)
  if (index === -1 || live.length < 2) return {}
  return { previous: live[(index - 1 + live.length) % live.length], next: live[(index + 1) % live.length] }
}
