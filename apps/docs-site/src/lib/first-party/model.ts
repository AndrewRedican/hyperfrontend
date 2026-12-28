import type { Day } from '../npm-downloads/dates'

/**
 * How a first-party fetch is known.
 *
 * `observed` is a record of the fetch itself: a log line naming the tarball,
 * or the entry a package manager's cache wrote when it stored it. `inferred`
 * is a record of something that fetches: a container that starts by
 * installing a pinned version, a build task that installs from a lockfile on
 * a machine with no cache. Neither is an estimate; what is uncertain about an
 * inferred fetch is carried by its ceiling.
 */
export type Evidence = 'observed' | 'inferred'

/** Where a record comes from. Each source is collected, and covers days, on its own. */
export type FirstPartySource = 'ci' | 'railway' | 'size' | 'local'

/** Every source, in the order a reader is told about them. */
export const FIRST_PARTY_SOURCES: readonly FirstPartySource[] = ['ci', 'railway', 'size', 'local']

/**
 * How many times one package was fetched by one event: at least, and at most.
 *
 * The first figure is what the record supports and is what gets attributed.
 * The second is the most the same record allows where something about it is
 * not known: installs that run side by side may each fetch the tarball, and a
 * cache restored from an earlier job may or may not hold it.
 */
export type Fetches = readonly [count: number, ceiling: number]

/** One thing our own infrastructure did that fetched published packages from the registry. */
export interface FirstPartyEvent {
  /** What the event is, unique for all time: collecting the same record twice yields the same id */
  readonly id: string
  /** When it happened, as an ISO-8601 UTC time; its UTC day is the day npm counts the fetch on */
  readonly at: string
  /** Where the record comes from */
  readonly source: FirstPartySource
  /** How the fetch is known */
  readonly evidence: Evidence
  /** The packages fetched, by full name */
  readonly fetches: Readonly<Record<string, Fetches>>
}

/** A run of days, both ends included. */
export type DaySpan = readonly [from: Day, to: Day]

/** What the ledger holds and how far each source reaches. */
export interface LedgerManifest {
  /** The version of this file's shape */
  readonly schema: 1
  /** When the ledger was last extended, as an ISO-8601 UTC time */
  readonly collectedAt: string
  /**
   * The days each source's records are complete for.
   *
   * A day outside every span of a source is a day that source says nothing
   * about, which is not the same as a day on which nothing was fetched.
   */
  readonly coverage: Readonly<Record<FirstPartySource, readonly DaySpan[]>>
}

/** The ledger: every event collected, and how far each source reaches. */
export interface Ledger {
  /** Every event, oldest first */
  readonly events: readonly FirstPartyEvent[]
  /** How far each source reaches */
  readonly manifest: LedgerManifest
}

/** The version of the ledger's shape this site reads and writes. */
export const LEDGER_SCHEMA = 1

/** The file the events are kept in, one a line. */
export const EVENTS_FILE = 'events.ndjson'

/** The file the coverage is kept in. */
export const MANIFEST_FILE = 'manifest.json'
