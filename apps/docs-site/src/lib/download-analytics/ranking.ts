import type { DayNumber } from './calendar'
import type { DailySeries } from './series'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { lastDay, sumBetween } from './series'

/**
 * What packages are ranked by. Each answers a different question: which has
 * been downloaded most in all, and which is downloaded most now.
 */
export type RankMeasure =
  /** Every download from the package's first day to the day ranked on */
  | 'total'
  /** The downloads of the days leading up to the day ranked on */
  | 'recent'

/** One package's place among the others on one day. */
export interface Standing {
  /** The package's full name */
  readonly name: string
  /** Its place, from 1 */
  readonly rank: number
  /** The figure it was ranked by */
  readonly value: number
}

/** The packages' places on one sampled day. */
export interface RankSample {
  /** The day ranked on */
  readonly day: DayNumber
  /** The packages that existed that day, first place first */
  readonly standings: readonly Standing[]
}

/** One package passing another between two samples. */
export interface Overtake {
  /** The sampled day by which it had happened */
  readonly day: DayNumber
  /** The package that moved ahead */
  readonly by: string
  /** The package it moved ahead of */
  readonly of: string
}

/**
 * Order figures from largest to smallest and number them.
 *
 * Equal figures are ordered by name, so two packages with the same count keep
 * their places between renders; each still takes a place of its own.
 *
 * @param values - Each package's figure
 * @returns The standings, first place first
 *
 * @example
 * ```typescript
 * rank([['a', 3], ['b', 9]]) // [{ name: 'b', rank: 1, value: 9 }, { name: 'a', rank: 2, value: 3 }]
 * ```
 */
export function rank(values: readonly (readonly [string, number])[]): Standing[] {
  return [...values]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([name, value], index) => ({ name, rank: index + 1, value }))
}

/**
 * The figure a package is ranked by on a day.
 *
 * @param series - The package's daily counts
 * @param day - The day ranked on
 * @param measure - What to rank by
 * @param window - How many days `recent` looks back over, the day itself included
 * @returns The figure
 *
 * @example
 * ```typescript
 * rankValue(series, frontier, 'recent', 30) // the last 30 days
 * ```
 */
export function rankValue(series: DailySeries, day: DayNumber, measure: RankMeasure, window: number): number {
  return sumBetween(series, measure === 'total' ? series.start : day - window + 1, day)
}

/**
 * Every package's place on each of a run of days.
 *
 * A package takes a place from the day it exists; before that it is absent,
 * not last. The packages ranked on a day are therefore the packages there
 * were that day, and a new one enters at the bottom of a longer list.
 *
 * @param packages - Every package's daily counts
 * @param days - The days to rank on, in order
 * @param measure - What to rank by
 * @param window - How many days `recent` looks back over
 * @returns One sample a day
 *
 * @example
 * ```typescript
 * rankHistory(packages, mondays, 'total', 30)[0].standings[0].name // the most downloaded package on the first Monday
 * ```
 */
export function rankHistory(
  packages: readonly DailySeries[],
  days: readonly DayNumber[],
  measure: RankMeasure,
  window: number
): RankSample[] {
  return days.map((day) => ({
    day,
    standings: rank(
      packages
        .filter((series) => series.counts.length > 0 && series.start <= day)
        .map((series): [string, number] => [series.name, rankValue(series, day < lastDay(series) ? day : lastDay(series), measure, window)])
    ),
  }))
}

/**
 * Every time a package passed another, read from a rank history.
 *
 * An overtake is dated to the first sample that shows it: with weekly samples
 * it happened in the week that ended there. A package entering the ranking
 * passes no one by arriving.
 *
 * @param history - The samples, in order
 * @returns The overtakes, oldest first
 *
 * @example
 * ```typescript
 * overtakes(history).filter((event) => event.by === '@hyperfrontend/features')
 * ```
 */
export function overtakes(history: readonly RankSample[]): Overtake[] {
  const events: Overtake[] = []
  let before = createMap<string, number>()
  for (const sample of history) {
    const now = createMap(sample.standings.map((standing): [string, number] => [standing.name, standing.rank]))
    for (const ahead of sample.standings) {
      const was = before.get(ahead.name)
      if (was === undefined) continue
      for (const behind of sample.standings) {
        const other = before.get(behind.name)
        if (other !== undefined && other < was && behind.rank > ahead.rank)
          events.push({ day: sample.day, by: ahead.name, of: behind.name })
      }
    }
    before = now
  }
  return events
}

/** How much of a total its largest parts account for. */
export interface Concentration {
  /** The sum of every figure */
  readonly total: number
  /** The share of the total the three largest figures hold, from 0 to 1 */
  readonly topThree: number
  /** How many of the largest figures it takes to reach half the total */
  readonly half: number
}

/**
 * How evenly a total is spread over the packages that make it up.
 *
 * @param standings - The packages, first place first
 * @returns The share of the three largest, and how many packages make up half
 *
 * @example
 * ```typescript
 * concentration(rank([['a', 50], ['b', 30], ['c', 10], ['d', 10]])) // { total: 100, topThree: 0.9, half: 1 }
 * ```
 */
export function concentration(standings: readonly Standing[]): Concentration {
  const total = standings.reduce((sum, standing) => sum + standing.value, 0)
  if (total === 0) return { total, topThree: 0, half: 0 }
  let running = 0
  let half = 0
  for (const standing of standings) {
    running += standing.value
    half += 1
    if (running * 2 >= total) break
  }
  return { total, topThree: standings.slice(0, 3).reduce((sum, standing) => sum + standing.value, 0) / total, half }
}
