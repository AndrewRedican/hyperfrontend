import type { DailySeries, Horizon } from './series'
import { describe, expect, it } from 'vitest'
import { bucketize, cumulate, lastDay, observedBetween, rollingMean, sumBetween, sumSeries } from './series'

const series: DailySeries = { name: 'a', start: 10, counts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }
const horizon: Horizon = { frontier: 19, revalidationDays: 3 }

describe('lastDay', () => {
  it('is the day of the last count', () => {
    expect(lastDay(series)).toBe(19)
  })
})

describe('sumBetween', () => {
  it('sums the days inside the span', () => {
    expect(sumBetween(series, 11, 13)).toBe(9)
  })

  it('counts only the days the series holds when the span starts before it', () => {
    expect(sumBetween(series, 0, 11)).toBe(3)
  })

  it('is zero for a span past the last count', () => {
    expect(sumBetween(series, 20, 30)).toBe(0)
  })
})

describe('observedBetween', () => {
  it('counts the days of the span the series holds', () => {
    expect(observedBetween(series, 8, 12)).toBe(3)
  })

  it('is zero for a span that misses the series', () => {
    expect(observedBetween(series, 0, 9)).toBe(0)
  })
})

describe('bucketize', () => {
  it('gives a period before the series no value', () => {
    expect(bucketize(series, [{ start: 0, end: 6 }], horizon)[0].value).toBeNull()
  })

  it('does not call a period before the series leading', () => {
    expect(bucketize(series, [{ start: 0, end: 6 }], horizon)[0].leading).toBe(false)
  })

  it('sums a period the series covers whole', () => {
    expect(bucketize(series, [{ start: 10, end: 12 }], horizon)[0]).toEqual({
      period: { start: 10, end: 12 },
      value: 6,
      observed: 3,
      whole: true,
      open: false,
      leading: false,
      provisional: false,
    })
  })

  it('marks the period the series starts inside as leading', () => {
    expect(bucketize(series, [{ start: 7, end: 13 }], horizon)[0].leading).toBe(true)
  })

  it('keeps the partial sum of a leading period', () => {
    expect(bucketize(series, [{ start: 7, end: 13 }], horizon)[0].value).toBe(10)
  })

  it('does not call a leading period whole', () => {
    expect(bucketize(series, [{ start: 7, end: 13 }], horizon)[0].whole).toBe(false)
  })

  it('marks a period that ends past the frontier as open', () => {
    expect(bucketize(series, [{ start: 17, end: 23 }], horizon)[0].open).toBe(true)
  })

  it('counts the observed days of an open period', () => {
    expect(bucketize(series, [{ start: 17, end: 23 }], horizon)[0].observed).toBe(3)
  })

  it('marks a whole period inside the revision window as provisional', () => {
    expect(bucketize(series, [{ start: 16, end: 17 }], horizon)[0].provisional).toBe(true)
  })

  it('does not mark a period that ended before the revision window', () => {
    expect(bucketize(series, [{ start: 14, end: 16 }], horizon)[0].provisional).toBe(false)
  })

  it('keeps a counted zero as zero', () => {
    expect(bucketize({ name: 'z', start: 10, counts: [0, 0] }, [{ start: 10, end: 11 }], horizon)[0].value).toBe(0)
  })

  it('does not call a period whole when the series stops before the frontier', () => {
    expect(bucketize({ name: 's', start: 10, counts: [1, 1] }, [{ start: 10, end: 13 }], horizon)[0].whole).toBe(false)
  })
})

describe('cumulate', () => {
  it('carries the total from the first day of the series', () => {
    expect(cumulate(series, [{ start: 13, end: 14 }])).toEqual([15])
  })

  it('has no value before the series starts', () => {
    expect(
      cumulate(series, [
        { start: 0, end: 9 },
        { start: 10, end: 10 },
      ])
    ).toEqual([null, 1])
  })

  it('repeats no total for a period past the last count', () => {
    expect(
      cumulate(series, [
        { start: 18, end: 19 },
        { start: 20, end: 21 },
      ])
    ).toEqual([55, null])
  })

  it('stops an open period at the last observed day', () => {
    expect(cumulate(series, [{ start: 17, end: 23 }])).toEqual([55])
  })
})

describe('sumSeries', () => {
  it('adds series day by day over the union of their days', () => {
    expect(
      sumSeries('both', [
        { name: 'a', start: 10, counts: [1, 2] },
        { name: 'b', start: 11, counts: [5, 5] },
      ])
    ).toEqual({
      name: 'both',
      start: 10,
      counts: [1, 7, 5],
    })
  })

  it('is a series of no counts when there is nothing to add', () => {
    expect(sumSeries('none', []).counts).toEqual([])
  })

  it('leaves out a series that holds no counts', () => {
    expect(
      sumSeries('one', [
        { name: 'empty', start: 0, counts: [] },
        { name: 'a', start: 10, counts: [4] },
      ])
    ).toEqual({
      name: 'one',
      start: 10,
      counts: [4],
    })
  })
})

describe('rollingMean', () => {
  const buckets = bucketize(
    series,
    [
      { start: 10, end: 11 },
      { start: 12, end: 13 },
      { start: 14, end: 15 },
      { start: 16, end: 17 },
      { start: 18, end: 19 },
      { start: 20, end: 21 },
    ],
    horizon
  )

  it('has no mean until a whole window is behind it', () => {
    expect(rollingMean(buckets, 2)[0]).toBeNull()
  })

  it('averages a bucket with the ones before it', () => {
    expect(rollingMean(buckets, 2)[1]).toBe(5)
  })

  it('has no mean where the window reaches an unobserved period', () => {
    expect(rollingMean(buckets, 2)[5]).toBeNull()
  })

  it('has no mean where the window holds a partial period', () => {
    expect(
      rollingMean(
        bucketize(
          series,
          [
            { start: 10, end: 16 },
            { start: 17, end: 23 },
          ],
          horizon
        ),
        2
      )[1]
    ).toBeNull()
  })
})
