import type { MetadataDocument, MetadataStore } from '@hyperfrontend/server/store'
import type { History, PackageHistory } from '../collector/collect'
import type { Day } from '../collector/dates'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { readCollection, writeDocument } from './documents'

/** The most days a package's document holds: its newest ten years, about half of what the store allows one document at 35 bytes a day. */
export const MAX_DAYS = 3650

/** The collection a package's history is kept in, one document a package under its full name. */
export const HISTORY = 'history'

/** One day of a package as its document holds it. */
export type StoredDay = {
  /** The UTC day. */
  readonly day: Day
  /** Downloads npm counted that day. */
  readonly downloads: number
}

/** A package's document: its history as the collection that wrote it left it. */
export type HistoryDocument = {
  /** The day the package was first published. */
  readonly created: Day
  /** The newest day npm had counted when the collection that wrote it ran. */
  readonly frontier: Day
  /** When that collection ran, as an ISO timestamp. */
  readonly collectedAt: string
  /** Its newest days, at most {@link MAX_DAYS}, in order with no gaps. */
  readonly days: readonly StoredDay[]
}

/**
 * Keeps a history to what its documents hold: each package's newest {@link MAX_DAYS} days.
 *
 * @param history - A history as a collection returned it.
 * @returns The same history with each package's older days left out.
 *
 * @example A package with one day too many
 * ```typescript
 * declare const collected: History // one package of 3,651 days
 *
 * bounded(collected).packages.get('@acme/a')?.days.length // => 3650
 * ```
 */
export function bounded(history: History): History {
  const packages = createMap<string, PackageHistory>()
  for (const [name, record] of history.packages) {
    packages.set(name, record.days.length > MAX_DAYS ? { created: record.created, days: record.days.slice(-MAX_DAYS) } : record)
  }
  return { frontier: history.frontier, collectedAt: history.collectedAt, packages }
}

/**
 * Writes the document of each package whose history differs from what its document holds.
 *
 * @param metadata - Where the documents are kept.
 * @param history - The history to keep, already bounded.
 * @param stored - The JSON text of each package's document as last written or read; updated as each is written.
 * @returns How many documents were written.
 *
 * @example Writing after a collection that brought a new day
 * ```typescript
 * declare const metadata: MetadataStore
 * declare const collected: History
 *
 * const stored = new Map<string, string>()
 * await storeHistory(metadata, bounded(collected), stored) // => 24, then 0 for the same history again
 * ```
 */
export async function storeHistory(metadata: MetadataStore, history: History, stored: Map<string, string>): Promise<number> {
  let written = 0
  for (const [name, record] of history.packages) {
    const document: HistoryDocument = {
      created: record.created,
      frontier: history.frontier,
      collectedAt: history.collectedAt,
      days: record.days.map(({ day, downloads }) => ({ day, downloads })),
    }
    // why: a package whose days did not change keeps the document of the collection that last changed it
    const text = stringify({ created: document.created, days: document.days })
    if (stored.get(name) === text) continue
    await writeDocument(metadata, HISTORY, name, document)
    stored.set(name, text)
    written += 1
  }
  return written
}

/**
 * Reads the history the store holds: every package's document, in the order the packages are tracked, the frontier the newest any of them
 * was written at.
 *
 * @param metadata - Where the documents are kept.
 * @param packages - The tracked packages, in order; a document of any other is left out.
 * @param stored - Filled with the JSON text of each document read, so a collection that changes nothing writes nothing.
 * @returns The history, or null where the store holds no document of a tracked package.
 *
 * @example Booting on a volume that holds yesterday's history
 * ```typescript
 * declare const metadata: MetadataStore
 *
 * const held = await readHistory(metadata, config.immutable.packages, new Map())
 * held?.frontier // => '2026-12-06'
 * ```
 */
export async function readHistory(
  metadata: MetadataStore,
  packages: readonly string[],
  stored: Map<string, string>
): Promise<History | null> {
  const documents = createMap<string, MetadataDocument>()
  for (const document of await readCollection(metadata, HISTORY)) documents.set(document.id, document)
  const read = createMap<string, PackageHistory>()
  let newest: HistoryDocument | null = null
  for (const name of packages) {
    const value = documents.get(name)?.value as HistoryDocument | undefined
    if (value === undefined) continue
    read.set(name, { created: value.created, days: value.days.map(({ day, downloads }) => ({ package: name, day, downloads })) })
    stored.set(name, stringify({ created: value.created, days: value.days }))
    if (newest === null || value.collectedAt > newest.collectedAt) newest = value
  }
  return newest === null ? null : { frontier: newest.frontier, collectedAt: newest.collectedAt, packages: read }
}
