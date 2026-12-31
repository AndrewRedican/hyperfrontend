import type { Records, Window } from '../state/records'
import type { SurfaceTally, Tally } from './tally'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createCounter, isInside, rankSurfaces } from './tally'

/** How many reports of a window there are, by kind and by where they stand. */
export interface ReportCounts {
  /** Every report. */
  readonly count: number
  /** The problems. */
  readonly problem: number
  /** The suggestions. */
  readonly suggestion: number
  /** Those the operator has not looked at. */
  readonly new: number
  /** Those the operator has looked at. */
  readonly reviewed: number
  /** Those the operator set aside. */
  readonly dismissed: number
}

/** The usefulness of every page together. */
export interface UsefulnessTally extends Tally {
  /** How many surfaces were rated. */
  readonly surfaces: number
}

/** What a window of feedback comes to. */
export interface Summary {
  /** The window. */
  readonly window: Window
  /** The surface it narrows to, or `null`. */
  readonly surface: string | null
  /** How satisfied visitors are with the website as a whole. Never narrowed to a surface, since it is about none. */
  readonly satisfaction: Tally
  /** How useful visitors found the pages, every page's ratings together. */
  readonly usefulness: UsefulnessTally
  /** The reports. */
  readonly reports: ReportCounts
  /** The surfaces rated lowest, of at least `least` ratings each: at most five. */
  readonly lowest: readonly SurfaceTally[]
}

/**
 * Tallies the usefulness of every surface rated in a window.
 *
 * @param records - The ratings and reports the service holds.
 * @param window - The stretch of time the tallies cover.
 * @param surface - The surface the tallies narrow to, or `null`.
 * @returns One tally a surface, in no particular order.
 *
 * @example
 * ```typescript
 * rankSurfaces(await surfaceTallies(records, { since, until }, '/docs'), 'lowest', 3)
 * ```
 */
export async function surfaceTallies(records: Records, window: Window, surface: string | null): Promise<SurfaceTally[]> {
  const counters = createMap<string, ReturnType<typeof createCounter>>()
  await records.eachRating(window, (rating) => {
    if (rating.question !== 'usefulness' || !isInside(rating.surface, surface)) return
    const key = rating.surface as string
    const counter = counters.get(key) ?? createCounter()
    counters.set(key, counter)
    counter.add(rating.stars)
  })
  return [...counters].map(([key, counter]) => ({ surface: key, ...counter.tally() }))
}

/**
 * Sums up a window of feedback: the website's satisfaction and the pages' usefulness, each its own tally and never one score; the reports by
 * kind and by review; and the lowest-rated surfaces.
 *
 * @param records - The ratings and reports the service holds.
 * @param window - The stretch of time the summary covers.
 * @param surface - The surface the usefulness and the reports narrow to, or `null`.
 * @param least - The fewest ratings a surface needs to be ranked among the lowest.
 * @returns The summary.
 *
 * @example The last week
 * ```typescript
 * await summarize(records, { since: now - 604800000, until: now + 1 }, null, 3)
 * ```
 */
export async function summarize(records: Records, window: Window, surface: string | null, least: number): Promise<Summary> {
  const satisfaction = createCounter()
  const usefulness = createCounter()
  await records.eachRating(window, (rating) => {
    if (rating.question === 'satisfaction') satisfaction.add(rating.stars)
    else if (isInside(rating.surface, surface)) usefulness.add(rating.stars)
  })
  const tallies = await surfaceTallies(records, window, surface)
  const counts = { count: 0, problem: 0, suggestion: 0, new: 0, reviewed: 0, dismissed: 0 }
  await records.eachReport(window, (report) => {
    if (!isInside(report.surface, surface)) return
    counts.count += 1
    counts[report.kind] += 1
    counts[report.status] += 1
  })
  return {
    window,
    surface,
    satisfaction: satisfaction.tally(),
    usefulness: { ...usefulness.tally(), surfaces: tallies.length },
    reports: counts,
    lowest: rankSurfaces(tallies, 'lowest', least).slice(0, 5),
  }
}
