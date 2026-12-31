import type { SurfaceTally } from './tally'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createCounter, isInside, rankSurfaces } from './tally'

/**
 * Builds a surface's tally from its stars.
 *
 * @param surface - The page the ratings are about.
 * @param stars - Each rating's stars.
 * @returns The tally of those stars under that page.
 */
function tallyOf(surface: string, stars: number[]): SurfaceTally {
  const counter = createCounter()
  stars.forEach((count) => counter.add(count))
  return { surface, ...counter.tally() }
}

const TALLIES = [tallyOf('/b', [2, 2, 2]), tallyOf('/a', [2, 2, 2]), tallyOf('/c', [5, 4]), tallyOf('/d', [1]), tallyOf('/e', [2, 2, 2, 2])]

describe('createCounter', () => {
  it('tallies the stars it is given', () => {
    const counter = createCounter()
    ;[5, 4, 4, 1].forEach((stars) => counter.add(stars))
    expect(counter.tally()).toEqual({ count: 4, distribution: [1, 0, 0, 2, 1], mean: 3.5 })
  })

  it('has no mean before its first rating', () => {
    expect(createCounter().tally()).toEqual({ count: 0, distribution: [0, 0, 0, 0, 0], mean: null })
  })
})

describe('rankSurfaces', () => {
  it('ranks the lowest mean first, more ratings first on a tie, then by path, leaving out the surfaces with too few ratings', () => {
    expect(rankSurfaces(TALLIES, 'lowest', 2).map((tally) => tally.surface)).toEqual(['/e', '/a', '/b', '/c'])
  })

  it('ranks the highest mean first', () => {
    expect(rankSurfaces(TALLIES, 'highest', 1).map((tally) => tally.surface)).toEqual(['/c', '/e', '/a', '/b', '/d'])
  })

  it('ranks the most ratings first', () => {
    expect(rankSurfaces(TALLIES, 'most', 1).map((tally) => tally.surface)).toEqual(['/e', '/a', '/b', '/c', '/d'])
  })
})

describe('isInside', () => {
  it.each([
    ['/docs/server', null, true],
    [null, null, true],
    ['/docs/server', '/docs', true],
    ['/docs', '/docs', true],
    ['/docsx', '/docs', false],
    [null, '/docs', false],
    ['/', '/', true],
    ['/docs', '/', false],
  ])('places %j inside %j: %j', (surface, filter, inside) => {
    expect(isInside(surface, filter)).toBe(inside)
  })
})
