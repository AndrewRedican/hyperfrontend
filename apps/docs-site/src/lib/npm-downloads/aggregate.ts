import type { Day } from './dates'
import type { DailyDownloads } from './model'

/** A package's tracked history, summed. */
export interface PackageTotal {
  /** Full npm package name */
  package: string
  /** Sum of every stored daily count */
  total: number
  /** First stored day, or null for a package with no days yet */
  firstDay: Day | null
  /** Last stored day, or null for a package with no days yet */
  lastDay: Day | null
}

/**
 * Sum a package's history and note its span.
 *
 * @param packageName - Full npm package name
 * @param records - Its daily records, in day order
 * @returns The total and the first and last day it covers
 *
 * @example
 * ```typescript
 * summarize('@x/y', [{ package: '@x/y', day: '2026-09-01', downloads: 2 }, { package: '@x/y', day: '2026-09-02', downloads: 3 }])
 * // { package: '@x/y', total: 5, firstDay: '2026-09-01', lastDay: '2026-09-02' }
 * ```
 */
export function summarize(packageName: string, records: readonly DailyDownloads[]): PackageTotal {
  return {
    package: packageName,
    total: records.reduce((sum, record) => sum + record.downloads, 0),
    firstDay: records[0]?.day ?? null,
    lastDay: records[records.length - 1]?.day ?? null,
  }
}

/**
 * Order packages from most downloaded to least.
 *
 * Ties, which happen between fresh packages with a handful of downloads each,
 * fall back to name order so the ranking is stable between builds.
 *
 * @param totals - The packages to rank, each carrying whatever else its caller keeps beside the total
 * @returns A new array of the same entries, highest total first
 *
 * @example
 * ```typescript
 * rankPackages([{ package: 'b', total: 1, ... }, { package: 'a', total: 9, ... }]).map((p) => p.package) // ['a', 'b']
 * ```
 */
export function rankPackages<T extends PackageTotal>(totals: readonly T[]): T[] {
  return [...totals].sort((a, b) => b.total - a.total || (a.package < b.package ? -1 : a.package > b.package ? 1 : 0))
}

/**
 * Sum every package's total into one ecosystem figure.
 *
 * This is a sum of raw npm package downloads, not of unique users or
 * installations: a package that depends on another in the ecosystem pulls
 * the second one down with it, and both are counted.
 *
 * @param totals - Every tracked package
 * @returns The sum
 *
 * @example
 * ```typescript
 * ecosystemTotal([{ total: 3, ... }, { total: 4, ... }]) // 7
 * ```
 */
export function ecosystemTotal(totals: readonly PackageTotal[]): number {
  return totals.reduce((sum, entry) => sum + entry.total, 0)
}
