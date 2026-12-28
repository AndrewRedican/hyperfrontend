import type { DailySeries } from './series'
import { describe, expect, it } from 'vitest'
import { compare, latestChange, periodOverPeriod, trailingChange, trailingTotal } from './growth'
import { bucketize } from './series'

describe('compare', () => {
  it('states both the count and the share between two comparable figures', () => {
    expect(compare(150, 120)).toEqual({ current: 150, previous: 120, absolute: 30, ratio: 0.25, basis: 'comparable' })
  })

  it('states a fall as a negative share', () => {
    expect(compare(60, 120).ratio).toBe(-0.5)
  })

  it('gives no percentage against zero', () => {
    expect(compare(12, 0)).toEqual({ current: 12, previous: 0, absolute: 12, ratio: null, basis: 'zero-baseline' })
  })

  it('gives no percentage against a baseline too small to divide by', () => {
    expect(compare(12, 4).basis).toBe('small-baseline')
  })

  it('still gives the count against a small baseline', () => {
    expect(compare(12, 4).absolute).toBe(8)
  })

  it('states nothing where the earlier figure is missing', () => {
    expect(compare(12, null)).toEqual({ current: 12, previous: null, absolute: null, ratio: null, basis: 'no-baseline' })
  })

  it('states nothing where the later figure is missing', () => {
    expect(compare(null, 12).basis).toBe('incomplete')
  })

  it('calls two zeros a zero baseline and no change', () => {
    expect(compare(0, 0).absolute).toBe(0)
  })
})

const series: DailySeries = { name: 'a', start: 12, counts: [5, 5, 10, 10, 20, 20, 30, 30, 7] }
// note: periods of two days from day 10: the series starts inside the second and the frontier falls inside the last
const periods = [10, 12, 14, 16, 18, 20].map((start) => ({ start, end: start + 1 }))
const buckets = bucketize(series, periods, { frontier: 20, revalidationDays: 1 })

describe('periodOverPeriod', () => {
  it('has no baseline for the first period', () => {
    expect(periodOverPeriod(buckets)[0].basis).toBe('incomplete')
  })

  it('has no baseline for the first whole period of a series', () => {
    expect(periodOverPeriod(buckets)[1].basis).toBe('no-baseline')
  })

  it('compares two whole periods', () => {
    expect(periodOverPeriod(buckets)[2].absolute).toBe(10)
  })

  it('does not compare a period still filling', () => {
    expect(periodOverPeriod(buckets)[5].basis).toBe('incomplete')
  })
})

describe('latestChange', () => {
  it('skips the period still filling', () => {
    expect(latestChange(buckets)?.index).toBe(4)
  })

  it('compares the last two whole periods', () => {
    expect(latestChange(buckets)?.change.ratio).toBe(0.5)
  })

  it('is null where no two whole periods stand together', () => {
    expect(latestChange(buckets.slice(0, 2))).toBeNull()
  })
})

describe('trailingChange', () => {
  it('compares the last days with the same number before them', () => {
    expect(trailingChange({ name: 'b', start: 0, counts: [10, 20, 30, 40] }, 3, 2)).toEqual({
      current: 70,
      previous: 30,
      absolute: 40,
      ratio: 40 / 30,
      basis: 'comparable',
    })
  })

  it('has no baseline for a package younger than two windows', () => {
    expect(trailingChange({ name: 'b', start: 1, counts: [20, 30, 40] }, 3, 2).basis).toBe('no-baseline')
  })

  it('has no baseline for a package first counted inside the window', () => {
    expect(trailingChange({ name: 'b', start: 3, counts: [40] }, 3, 2).basis).toBe('no-baseline')
  })

  it('states what a package first counted inside the window has gathered', () => {
    expect(trailingChange({ name: 'b', start: 3, counts: [40] }, 3, 2).current).toBe(40)
  })

  it('is incomplete where the series stops before the frontier', () => {
    expect(trailingChange({ name: 'b', start: 0, counts: [10, 20, 30] }, 3, 2).basis).toBe('incomplete')
  })
})

describe('trailingTotal', () => {
  it('sums whatever part of the window the series covers', () => {
    expect(trailingTotal({ name: 'b', start: 3, counts: [40] }, 3, 30)).toBe(40)
  })
})
