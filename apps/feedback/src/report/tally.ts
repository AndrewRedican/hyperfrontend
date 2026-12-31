import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** How many ratings gave one star, two, and so on to five. */
export type Distribution = readonly [number, number, number, number, number]

/** What the ratings of one question, over one set of surfaces, add up to. */
export interface Tally {
  /** How many ratings. */
  readonly count: number
  /** How many gave each number of stars. */
  readonly distribution: Distribution
  /** The mean number of stars, or `null` when there is no rating. */
  readonly mean: number | null
}

/** The tally of one surface. */
export interface SurfaceTally extends Tally {
  /** The surface. */
  readonly surface: string
}

/** How surfaces are ranked. */
export type SurfaceOrder = 'lowest' | 'highest' | 'most'

/** A tally that ratings are added to, one at a time. */
export interface Counter {
  /** Adds one rating's stars. */
  add(stars: number): void
  /** What the ratings added so far come to. */
  tally(): Tally
}

/**
 * Starts a tally of the ratings of one question.
 *
 * @returns The counter, empty.
 *
 * @example
 * ```typescript
 * const counter = createCounter()
 * ;[5, 4, 4].forEach((stars) => counter.add(stars))
 * counter.tally() // => { count: 3, distribution: [0, 0, 0, 2, 1], mean: 4.333333333333333 }
 * ```
 */
export function createCounter(): Counter {
  const distribution = [0, 0, 0, 0, 0]
  let count = 0
  let sum = 0
  return {
    add: (stars) => {
      distribution[stars - 1] = (distribution[stars - 1] as number) + 1
      count += 1
      sum += stars
    },
    tally: () =>
      freeze({ count, distribution: freeze([...distribution]) as unknown as Distribution, mean: count === 0 ? null : sum / count }),
  }
}

/**
 * Ranks the tallies of surfaces. A mean of few ratings says little, so a surface with fewer than `least` ratings is left out of the ranking;
 * ties keep the surface with more ratings first, then the surfaces in the order of their paths, so the same ratings always rank the same.
 *
 * @param tallies - The tallies, one a surface.
 * @param order - `lowest` or `highest` mean first, or `most` ratings first.
 * @param least - The fewest ratings a surface needs to be ranked.
 * @returns The ranked tallies.
 *
 * @example The lowest-rated surfaces of at least three ratings
 * ```typescript
 * rankSurfaces(tallies, 'lowest', 3).slice(0, 5)
 * ```
 */
export function rankSurfaces(tallies: readonly SurfaceTally[], order: SurfaceOrder, least: number): SurfaceTally[] {
  const sign = order === 'highest' ? -1 : 1
  return tallies
    .filter((tally) => tally.count >= least)
    .sort((a, b) => {
      const byMean = order === 'most' ? 0 : sign * ((a.mean as number) - (b.mean as number))
      const byCount = b.count - a.count
      return byMean !== 0 ? byMean : byCount !== 0 ? byCount : a.surface < b.surface ? -1 : 1
    })
}

/**
 * Tells whether a surface lies inside the part of the website a filter names: the filter's own page and every page below it.
 *
 * @param surface - A surface, or `null` for the website as a whole.
 * @param filter - The surface a query names, or `null` for no filter.
 * @returns `true` when the surface is inside the filter.
 *
 * @example
 * ```typescript
 * isInside('/docs/libraries/server/store', '/docs/libraries/server') // => true
 * isInside('/docs/libraries/server-tools', '/docs/libraries/server') // => false
 * ```
 */
export function isInside(surface: string | null, filter: string | null): boolean {
  if (filter === null) return true
  return surface !== null && (filter === '/' ? surface === '/' : surface === filter || surface.startsWith(`${filter}/`))
}
