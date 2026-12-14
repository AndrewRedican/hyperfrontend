import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** A complete set, as retention judges it. */
export interface CompleteSet {
  /** The set's id, which says only which of two sets is newer. */
  readonly set: string
  /** When its turn started by its manifest, which says its day and its month. */
  readonly startedAt: number
}

/** A set with a marker and no manifest. */
export interface IncompleteSet {
  /** The set's id. */
  readonly set: string
  /** When the store wrote its marker, by the store's own clock. */
  readonly modifiedAt: number
}

/** How many sets are kept. */
export interface RetentionLimits {
  /** The days whose newest set is kept. */
  readonly backupDays: number
  /** The months whose oldest set is kept. */
  readonly backupMonths: number
}

/** The sets a turn deletes. */
export interface RetentionPlan {
  /** Complete sets no rule keeps, oldest first: each is deleted manifest first. */
  readonly complete: readonly string[]
  /** Incomplete sets past their time, oldest first: each is deleted marker last. */
  readonly incomplete: readonly string[]
}

// note: How long a set without a manifest is left alone before a later turn removes it.
export const INCOMPLETE_MS = 172800000

/**
 * Picks one set of each of the newest periods that have one.
 *
 * @param sets - The complete sets, oldest first.
 * @param period - The length of a period's text in an ISO date: 10 for a day, 7 for a month.
 * @param periods - How many periods are kept.
 * @param newest - Whether a period keeps its newest set, or its oldest.
 * @returns The ids kept.
 */
function onePerPeriod(sets: readonly CompleteSet[], period: number, periods: number, newest: boolean): readonly string[] {
  const kept = createMap<string, string>()
  for (const entry of sets) {
    const name = createDate(entry.startedAt).toISOString().slice(0, period)
    if (newest || !kept.has(name)) kept.set(name, entry.set)
  }
  return [...kept.keys()]
    .sort()
    .slice(max(0, kept.size - periods))
    .map((name) => kept.get(name) as string)
}

/**
 * Decides which sets a turn deletes, once it has written a complete one. Of the complete sets it keeps the newest of each of the newest
 * days that have one, the oldest of each of the newest months that have one, and the newest in any case. A set's day and month are those
 * of its manifest's start and never of its id, so sets written under a clock that was wrong bend retention for themselves alone. An
 * incomplete set goes once the store wrote its marker more than 48 h ago, by the store's own clock.
 *
 * @param complete - Every set with a manifest.
 * @param incomplete - Every set with a marker and no manifest.
 * @param limits - The days and months kept.
 * @param now - Wall time, in milliseconds.
 * @returns The sets to delete.
 *
 * @example Two sets of one day, with one day kept
 * ```typescript
 * setsToDrop(
 *   [
 *     { set: '20261207020000000', startedAt: Date.UTC(2026, 11, 7, 2) },
 *     { set: '20261207140000000', startedAt: Date.UTC(2026, 11, 7, 14) },
 *   ],
 *   [],
 *   { backupDays: 1, backupMonths: 0 },
 *   Date.UTC(2026, 11, 7, 15)
 * ) // { complete: ['20261207020000000'], incomplete: [] }
 * ```
 */
export function setsToDrop(
  complete: readonly CompleteSet[],
  incomplete: readonly IncompleteSet[],
  limits: RetentionLimits,
  now: number
): RetentionPlan {
  const ordered = [...complete].sort((left, right) => (left.set < right.set ? -1 : 1))
  const kept = createSet([
    ...onePerPeriod(ordered, 10, limits.backupDays, true),
    ...onePerPeriod(ordered, 7, limits.backupMonths, false),
    ...ordered.slice(-1).map((entry) => entry.set),
  ])
  return freeze({
    complete: ordered.map((entry) => entry.set).filter((set) => !kept.has(set)),
    incomplete: incomplete
      .filter((entry) => now - entry.modifiedAt > INCOMPLETE_MS)
      .map((entry) => entry.set)
      .sort(),
  })
}
