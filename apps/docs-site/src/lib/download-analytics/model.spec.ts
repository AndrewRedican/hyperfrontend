import type { Release } from './releases'
import { describe, expect, it } from 'vitest'
import { countedDays, drawSeries, MEAN_WINDOWS, peakOf, periodAt, periodsInView, releasesByPeriod } from './model'

const periods = [0, 7, 14, 21].map((start) => ({ start, end: start + 6 }))
const horizon = { frontier: 24, revalidationDays: 3 }
const daily = { name: '@x/y', start: 3, counts: Array.from({ length: 22 }, (_, index) => index + 1) }
const drawn = drawSeries(daily, 'y', 0, periods, 'week', horizon)

describe('drawSeries', () => {
  it('keeps the key of the series it folds', () => {
    expect(drawn.key).toBe('@x/y')
  })

  it('folds the counts to one bucket a period', () => {
    expect(drawn.buckets.map((bucket) => bucket.value)).toEqual([10, 56, 105, 82])
  })

  it('carries the running total to the end of each period', () => {
    expect(drawn.cumulative).toEqual([10, 66, 171, 253])
  })

  it('has no average for a granularity without one', () => {
    expect(drawSeries(daily, 'y', 0, periods, 'quarter', horizon).mean).toEqual([null, null, null, null])
  })

  it('averages over the window of its granularity', () => {
    expect(
      drawSeries(
        daily,
        'y',
        0,
        [
          { start: 3, end: 3 },
          { start: 4, end: 4 },
        ],
        'day',
        horizon
      ).mean
    ).toHaveLength(2)
  })
})

describe('MEAN_WINDOWS', () => {
  it('averages days over a week', () => {
    expect(MEAN_WINDOWS.day).toBe(7)
  })
})

describe('periodsInView', () => {
  it('includes a period the view only touches', () => {
    expect(periodsInView(periods, { from: 6, to: 14 })).toEqual([0, 3])
  })

  it('is empty for a view past every period', () => {
    expect(periodsInView(periods, { from: 40, to: 50 })).toEqual([4, 4])
  })
})

describe('periodAt', () => {
  it('finds the period a moment falls in', () => {
    expect(periodAt(periods, 13.9)).toBe(1)
  })

  it('finds the first period at its first moment', () => {
    expect(periodAt(periods, 0)).toBe(0)
  })

  it('is -1 before the first period', () => {
    expect(periodAt(periods, -1)).toBe(-1)
  })

  it('is -1 after the last period', () => {
    expect(periodAt(periods, 28)).toBe(-1)
  })
})

describe('peakOf', () => {
  it('finds the largest period value in view', () => {
    expect(peakOf([drawn], 0, 4, false)).toBe(105)
  })

  it('finds the largest running total in view', () => {
    expect(peakOf([drawn], 0, 2, true)).toBe(66)
  })

  it('is zero where nothing has a value', () => {
    expect(peakOf([], 0, 4, false)).toBe(0)
  })
})

describe('releasesByPeriod', () => {
  const release = (day: number): Release => ({ package: '@x/y', version: `1.0.${day}`, at: '', day, step: 'patch', notes: null })

  it('groups releases by the period they fall in', () => {
    expect([...releasesByPeriod([release(1), release(2), release(15)], periods)].map(([index, held]) => [index, held.length])).toEqual([
      [0, 2],
      [2, 1],
    ])
  })

  it('leaves out a release outside every period', () => {
    expect(releasesByPeriod([release(99)], periods).size).toBe(0)
  })
})

describe('countedDays', () => {
  it('stops at the newest day counted', () => {
    expect(countedDays({ from: 10.4, to: 30.2 }, horizon)).toEqual([10, 24])
  })
})
