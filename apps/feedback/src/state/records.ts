import type { JsonValue } from '@hyperfrontend/server'
import type { Collection, MetadataDocument, MetadataStore } from '@hyperfrontend/server/store'
import type { Named } from '../contract/reference'
import type { Rating, Report } from '../contract/submissions'
import type { RatingDocument, ReportDocument, ReviewStatus } from './documents'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { typedCollection } from '@hyperfrontend/server/store'
import { idTime, nameRecord, timeOfId } from '../contract/reference'
import { isRatingDocument, isReportDocument } from './documents'

/** A stretch of time, its start included and its end left out, in milliseconds since the epoch. */
export interface Window {
  /** The first moment in it. */
  readonly since: number
  /** The first moment after it. */
  readonly until: number
}

/** The id a record is kept under. */
export interface Identity {
  /** Its time in fifteen digits, `-`, and its random part. */
  readonly id: string
}

/** A record with the id it is kept under. */
export type Stored<Value> = Value & Identity

/** How many records the service holds of each kind. */
export interface Held {
  /** The ratings. */
  ratings: number
  /** The reports. */
  reports: number
}

/** What one trim removed or changed. */
export interface Trimmed {
  /** The ratings past their days, removed. */
  readonly ratings: number
  /** The reports past their days, removed. */
  readonly reports: number
  /** The reports whose contact address was past its days, kept without it. */
  readonly contacts: number
}

/** The records of the service, on its metadata store. */
export interface Records {
  /** How many it holds of each kind, counted at open and kept as it writes. */
  readonly held: Readonly<Held>
  /** Keeps a rating, and names it. */
  addRating(rating: Rating, at: number): Promise<Named>
  /** Keeps a report, new and unreviewed, with the digest of the key its visitor may delete it with, and names it. */
  addReport(report: Report, at: number, keyDigest: string): Promise<Named>
  /** Visits every rating of a window, oldest first, until a visit answers `false`. */
  eachRating(window: Window, visit: (rating: Stored<RatingDocument>) => boolean | void): Promise<void>
  /** Visits every report of a window, oldest first, until a visit answers `false`. */
  eachReport(window: Window, visit: (report: Stored<ReportDocument>) => boolean | void): Promise<void>
  /** The report under an id, or `null`. */
  report(id: string): Promise<Stored<ReportDocument> | null>
  /** Sets a report's status; resolves with the report as it now stands, or `null` when there is none. */
  review(id: string, status: ReviewStatus, at: number): Promise<Stored<ReportDocument> | null>
  /** Removes a report; `true` when there was one. */
  remove(id: string): Promise<boolean>
  /** Removes what is past its days and the contact addresses past theirs, at most `most` records of each kind a call. */
  trim(cutoffs: Cutoffs, most: number, signal: AbortSignal): Promise<Trimmed>
}

/** The moments before which each kind of record is past its days. */
export interface Cutoffs {
  /** Ratings received before it are removed. */
  readonly ratings: number
  /** Reports received before it are removed. */
  readonly reports: number
  /** Reports received before it lose their contact address. */
  readonly contacts: number
}

/** What the records are opened with. */
export interface RecordOptions {
  /** The store. */
  readonly store: MetadataStore
  /** The tenant the records are kept under. */
  readonly tenant: string
  /** The source of random bytes a name takes; the system's when omitted. */
  readonly random?: (size: number) => Uint8Array
}

// note: The most documents one page of the store lists.
const PAGE = 200

/**
 * Lists a collection's documents from the start of a window to its end or to the end of the collection, page by page.
 *
 * @param collection - The ratings or the reports.
 * @param tenant - The tenant the records are kept under.
 * @param window - The stretch of time listed.
 * @param visit - Called with each document of the window, oldest first; `false` ends the listing.
 */
async function walk<Value extends JsonValue>(
  collection: Collection<Value>,
  tenant: string,
  window: Window,
  visit: (document: MetadataDocument<Value>) => boolean | void
): Promise<void> {
  // how: an id begins with its time in fifteen digits, so every id of a time at or after `since` sorts after that time written alone
  let after: string | undefined = idTime(window.since)
  while (after !== undefined) {
    const page: Awaited<ReturnType<Collection<Value>['list']>> = await collection.list(tenant, { after, limit: PAGE })
    for (const document of page.data) {
      if (timeOfId(document.id) >= window.until || visit(document) === false) return
    }
    after = page.after
  }
}

/**
 * Counts a collection's documents.
 *
 * @param collection - The ratings or the reports.
 * @param tenant - The tenant the records are kept under.
 * @returns How many it holds.
 */
async function count<Value extends JsonValue>(collection: Collection<Value>, tenant: string): Promise<number> {
  let held = 0
  await walk(collection, tenant, { since: 0, until: MAX_SAFE_INTEGER }, () => void (held += 1))
  return held
}

/**
 * Keeps a new document under a fresh name, naming it again in the one case in a trillion that its name is taken.
 *
 * @param collection - The ratings or the reports.
 * @param options - The tenant and the source of random bytes.
 * @param at - When it was received.
 * @param value - The document.
 * @returns Its name.
 * @throws {Error} When a second name is taken as well, which says the source of random bytes repeats itself.
 */
async function keep<Value extends JsonValue>(
  collection: Collection<Value>,
  options: RecordOptions,
  at: number,
  value: Value
): Promise<Named> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const named = nameRecord(at, options.random)
    if ((await collection.put(options.tenant, named.id, value, null)) !== null) return named
  }
  throw createError('feedback: two fresh names were both taken, so the source of random bytes repeats itself')
}

/**
 * Removes the documents of a collection received before a cutoff, oldest first.
 *
 * @param collection - The ratings or the reports.
 * @param tenant - The tenant the records are kept under.
 * @param cutoff - Documents received before it are removed.
 * @param most - The most removed in one call.
 * @param signal - Ends the removal between two documents.
 * @returns How many were removed.
 */
async function removeBefore<Value extends JsonValue>(
  collection: Collection<Value>,
  tenant: string,
  cutoff: number,
  most: number,
  signal: AbortSignal
): Promise<number> {
  const old: MetadataDocument<Value>[] = []
  await walk(collection, tenant, { since: 0, until: cutoff }, (document) => old.push(document) < most)
  let removed = 0
  for (const document of old) {
    if (signal.aborted) break
    // why: a document written since it was listed is left for the next trim, which lists it again
    if (await collection.delete(tenant, document.id, document.version)) removed += 1
  }
  return removed
}

/**
 * Opens the records of the service on its metadata store, two collections of one tenant: the ratings and the reports, each kept under an id
 * that begins with the time it was received, so a window of time is one listing of the store and a reference names its record without an
 * index. It counts both collections before it resolves, so the service knows how near it is to its capacity.
 *
 * @param options - The store, the tenant and the source of random bytes.
 * @returns The records, counted.
 *
 * @example Keeping a rating and counting it
 * ```typescript
 * import { memoryMetadataStore } from '@hyperfrontend/server/store'
 *
 * const records = await openRecords({ store: memoryMetadataStore(), tenant: 'hyperfrontend' })
 * await records.addRating({ question: 'satisfaction', surface: null, stars: 5 }, Date.now())
 * records.held // => { ratings: 1, reports: 0 }
 * ```
 */
export async function openRecords(options: RecordOptions): Promise<Records> {
  const { tenant } = options
  const ratings = typedCollection(options.store, 'ratings', isRatingDocument)
  const reports = typedCollection(options.store, 'reports', isReportDocument)
  const held: Held = { ratings: await count(ratings, tenant), reports: await count(reports, tenant) }
  const stored = <Value extends RatingDocument | ReportDocument>(document: MetadataDocument<Value>): Stored<Value> => ({
    ...document.value,
    id: document.id,
  })
  return {
    held,
    addRating: async (rating, at) => {
      const named = await keep<RatingDocument>(ratings, options, at, { ...rating, at })
      held.ratings += 1
      return named
    },
    addReport: async (report, at, keyDigest) => {
      const named = await keep<ReportDocument>(reports, options, at, { ...report, at, status: 'new', reviewedAt: null, keyDigest })
      held.reports += 1
      return named
    },
    eachRating: (window, visit) => walk(ratings, tenant, window, (document) => visit(stored(document))),
    eachReport: (window, visit) => walk(reports, tenant, window, (document) => visit(stored(document))),
    report: async (id) => {
      const document = await reports.get(tenant, id)
      return document === null ? null : stored(document)
    },
    review: async (id, status, at) => {
      const document = await reports.get(tenant, id)
      if (document === null) return null
      const written = await reports.put(tenant, id, { ...document.value, status, reviewedAt: at }, document.version)
      return written === null ? null : stored(written)
    },
    remove: async (id) => {
      const document = await reports.get(tenant, id)
      const removed = document !== null && (await reports.delete(tenant, id, document.version))
      if (removed) held.reports -= 1
      return removed
    },
    trim: async (cutoffs, most, signal) => {
      const removedRatings = await removeBefore(ratings, tenant, cutoffs.ratings, most, signal)
      held.ratings -= removedRatings
      const removedReports = await removeBefore(reports, tenant, cutoffs.reports, most, signal)
      held.reports -= removedReports
      const keeping: MetadataDocument<ReportDocument>[] = []
      await walk(reports, tenant, { since: 0, until: cutoffs.contacts }, (document) => {
        if (document.value.contact !== null) keeping.push(document)
        return keeping.length < most
      })
      let contacts = 0
      for (const document of keeping) {
        if (signal.aborted) break
        if ((await reports.put(tenant, document.id, { ...document.value, contact: null }, document.version)) !== null) contacts += 1
      }
      return { ratings: removedRatings, reports: removedReports, contacts }
    },
  }
}
