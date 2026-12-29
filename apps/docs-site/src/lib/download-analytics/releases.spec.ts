import type { Release } from './releases'
import type { DailySeries } from './series'
import { describe, expect, it } from 'vitest'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { dayNumber } from './calendar'
import { buildReleases, clusterReleases, releaseDayShare, releaseImpact, stepBetween } from './releases'

/**
 * A series of sixty days at ten a day with a hundred on one of them.
 *
 * @param spike - The day of the hundred
 * @returns Sixty daily counts from day zero
 */
function seriesWithSpike(spike: number): DailySeries {
  return { name: 'a', start: 0, counts: Array.from({ length: 60 }, (_, day) => (day === spike ? 100 : 10)) }
}

/**
 * A release on a day.
 *
 * @param day - The day published
 * @returns A patch of package `a` published then
 */
function releaseOn(day: number): Release {
  return { package: 'a', version: `1.0.${day}`, at: '2026-01-01T00:00:00.000Z', day, step: 'patch', notes: null }
}

describe('releaseImpact', () => {
  it('averages the week before the day', () => {
    expect(releaseImpact(seriesWithSpike(20), 20, []).before).toBe(10)
  })

  it('averages the week that starts on the day', () => {
    expect(releaseImpact(seriesWithSpike(20), 20, []).around).toBe(160 / 7)
  })

  it('averages the three weeks after that', () => {
    expect(releaseImpact(seriesWithSpike(20), 20, []).later).toBe(10)
  })

  it('states the count of the day itself', () => {
    expect(releaseImpact(seriesWithSpike(20), 20, []).onDay).toBe(100)
  })

  it('has no figure before a release in the first week of a series', () => {
    expect(releaseImpact(seriesWithSpike(3), 3, []).before).toBeNull()
  })

  it('has no later figure where the window runs past what was observed', () => {
    expect(releaseImpact(seriesWithSpike(40), 40, []).later).toBeNull()
  })

  it('has no figure for the day itself where it was not observed', () => {
    expect(releaseImpact(seriesWithSpike(20), 70, []).onDay).toBeNull()
  })

  it('counts the other releases inside the later window', () => {
    expect(releaseImpact(seriesWithSpike(20), 20, [5, 20, 22, 47, 48]).followedBy).toBe(2)
  })
})

describe('releaseDayShare', () => {
  it('divides the downloads between days with a release and days without', () => {
    expect(releaseDayShare(seriesWithSpike(20), createSet([20, 21]), 0, 59)).toEqual({
      days: 60,
      releaseDays: 2,
      downloads: 690,
      onReleaseDays: 110,
    })
  })

  it('counts only the observed days of the span', () => {
    expect(releaseDayShare(seriesWithSpike(20), createSet([70]), 50, 80).days).toBe(10)
  })
})

describe('clusterReleases', () => {
  const releases = [releaseOn(1), releaseOn(2), releaseOn(3), releaseOn(10)]

  it('joins releases closer than the gap into one mark', () => {
    expect(clusterReleases(releases, (day) => day * 5, 14).map((cluster) => cluster.releases.length)).toEqual([3, 1])
  })

  it('places a mark at the mean of its releases', () => {
    expect(clusterReleases(releases, (day) => day * 5, 14)[0].x).toBe(10)
  })

  it('states the span of days a mark covers', () => {
    expect(clusterReleases(releases, (day) => day * 5, 14)[0]).toMatchObject({ from: 1, to: 3 })
  })

  it('splits a cluster once its releases sit further apart than the gap', () => {
    expect(clusterReleases(releases, (day) => day * 20, 14)).toHaveLength(4)
  })

  it('keeps every two marks at least the gap apart, however dense the releases', () => {
    const marks = clusterReleases([1, 2, 3, 4, 5, 6].map(releaseOn), (day) => day * 5, 14)
    expect(marks.slice(1).every((mark, index) => mark.x - marks[index].x >= 14)).toBe(true)
  })

  it('loses no release to a fold', () => {
    const marks = clusterReleases([1, 2, 3, 4, 5, 6].map(releaseOn), (day) => day * 5, 14)
    expect(marks.reduce((count, mark) => count + mark.releases.length, 0)).toBe(6)
  })
})

describe('stepBetween', () => {
  it('calls the first version initial', () => {
    expect(stepBetween('0.1.0', null)).toBe('initial')
  })

  it('reads a change of major', () => {
    expect(stepBetween('1.0.0', '0.9.4')).toBe('major')
  })

  it('reads a change of minor', () => {
    expect(stepBetween('0.10.0', '0.9.1')).toBe('minor')
  })

  it('reads a change of patch', () => {
    expect(stepBetween('0.9.2', '0.9.1')).toBe('patch')
  })

  it('treats a version it cannot read as a patch', () => {
    expect(stepBetween('not-a-version', '0.9.1')).toBe('patch')
  })
})

describe('buildReleases', () => {
  const publications = [
    { package: '@x/y', version: '1.1.0', publishedAt: '2026-07-02T08:30:00.000Z' },
    { package: '@x/a', version: '0.1.0', publishedAt: '2026-07-02T08:30:00.000Z' },
    { package: '@x/y', version: '1.0.0', publishedAt: '2026-06-28T23:59:59.000Z' },
  ]
  const releases = buildReleases(publications, (name, version) =>
    name === '@x/y' && version === '1.1.0' ? { breaking: false, features: 1, fixes: 0, other: 0 } : null
  )

  it('orders releases by time, then by package', () => {
    expect(releases.map((release) => `${release.package}@${release.version}`)).toEqual(['@x/y@1.0.0', '@x/a@0.1.0', '@x/y@1.1.0'])
  })

  it('places a release on the UTC day it was published', () => {
    expect(releases[0].day).toBe(dayNumber('2026-06-28'))
  })

  it('reads each step against the version of the same package before it', () => {
    expect(releases.map((release) => release.step)).toEqual(['initial', 'initial', 'minor'])
  })

  it('carries the notes a version has', () => {
    expect(releases[2].notes?.features).toBe(1)
  })

  it('carries null where the changelog has no entry', () => {
    expect(releases[0].notes).toBeNull()
  })
})
