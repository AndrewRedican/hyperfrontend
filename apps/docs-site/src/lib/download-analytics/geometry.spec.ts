import type { Point } from './geometry'
import { describe, expect, it } from 'vitest'
import { dayNumber } from './calendar'
import { areaPath, clampView, dayAt, downsample, linePath, panView, runsOf, timeAxis, valueAxis, xOf, zoomView } from './geometry'

describe('xOf and dayAt', () => {
  it('puts the first day at the left edge', () => {
    expect(xOf(10, { from: 10, to: 19 }, 500)).toBe(0)
  })

  it('ends the last day at the right edge', () => {
    expect(xOf(20, { from: 10, to: 19 }, 500)).toBe(500)
  })

  it('reads a position back as a moment', () => {
    expect(dayAt(250, { from: 10, to: 19 }, 500)).toBe(15)
  })
})

describe('clampView', () => {
  const bounds = { from: 0, to: 100 }

  it('moves a view that starts too early back inside, keeping its length', () => {
    expect(clampView({ from: -5, to: 20 }, bounds)).toEqual({ from: 0, to: 25 })
  })

  it('moves a view that ends too late back inside', () => {
    expect(clampView({ from: 90, to: 110 }, bounds)).toEqual({ from: 80, to: 100 })
  })

  it('never shows more than there is', () => {
    expect(clampView({ from: -50, to: 500 }, bounds)).toEqual(bounds)
  })

  it('never zooms below a week', () => {
    expect(clampView({ from: 50, to: 51 }, bounds)).toEqual({ from: 50, to: 56 })
  })

  it('shows all of a history shorter than a week', () => {
    expect(clampView({ from: 1, to: 2 }, { from: 0, to: 3 })).toEqual({ from: 0, to: 3 })
  })
})

describe('zoomView', () => {
  const bounds = { from: 0, to: 99 }

  it('keeps the anchor where it is while zooming in', () => {
    expect(zoomView({ from: 0, to: 99 }, 50, 0.5, bounds)).toEqual({ from: 25, to: 74 })
  })

  it('stops zooming out at the bounds', () => {
    expect(zoomView({ from: 25, to: 74 }, 50, 10, bounds)).toEqual(bounds)
  })
})

describe('panView', () => {
  it('moves the view later', () => {
    expect(panView({ from: 10, to: 19 }, 5, { from: 0, to: 50 })).toEqual({ from: 15, to: 24 })
  })

  it('stops at the last day there is', () => {
    expect(panView({ from: 10, to: 19 }, 100, { from: 0, to: 50 })).toEqual({ from: 41, to: 50 })
  })
})

describe('valueAxis', () => {
  it('rounds the ceiling up to a clean figure', () => {
    expect(valueAxis(84, 200, 4).ceiling).toBe(100)
  })

  it('places ticks at whole steps from zero', () => {
    expect(valueAxis(84, 200, 5).ticks.map((tick) => tick.value)).toEqual([0, 20, 40, 60, 80, 100])
  })

  it('puts zero at the bottom of the plot', () => {
    expect(valueAxis(84, 200, 4).ticks[0].y).toBe(200)
  })

  it('never places a tick between two whole downloads', () => {
    expect(valueAxis(3, 200, 5).ticks.map((tick) => tick.value)).toEqual([0, 1, 2, 3])
  })

  it('still has an axis when nothing was downloaded', () => {
    expect(valueAxis(0, 200, 4).ceiling).toBe(1)
  })
})

describe('timeAxis', () => {
  it('counts a year by months, as many as fit', () => {
    expect(timeAxis({ from: dayNumber('2026-01-01'), to: dayNumber('2026-12-31') }, 720).map((tick) => tick.label)).toEqual([
      'Jan 2026',
      'Mar',
      'May',
      'Jul',
      'Sep',
      'Nov',
    ])
  })

  it('counts a fortnight by days', () => {
    expect(timeAxis({ from: dayNumber('2026-12-14'), to: dayNumber('2026-12-27') }, 1100)[1].label).toBe('Dec 15')
  })

  it('counts a quarter by Mondays', () => {
    expect(timeAxis({ from: dayNumber('2026-10-01'), to: dayNumber('2026-12-27') }, 1000)[0].label).toBe('Oct 5, 2026')
  })

  it('writes the year again where it changes', () => {
    expect(timeAxis({ from: dayNumber('2026-10-01'), to: dayNumber('2027-03-31') }, 720).map((tick) => tick.label)).toEqual([
      'Oct 2026',
      'Nov',
      'Dec',
      'Jan 2027',
      'Feb',
      'Mar',
    ])
  })

  it('counts a decade by years', () => {
    expect(
      timeAxis({ from: dayNumber('2026-01-01'), to: dayNumber('2035-12-31') }, 800)
        .map((tick) => tick.label)
        .slice(0, 2)
    ).toEqual(['2026', '2027'])
  })

  it('places a tick where its day starts', () => {
    expect(timeAxis({ from: dayNumber('2026-01-01'), to: dayNumber('2026-12-31') }, 730)[0].x).toBe(0)
  })

  it('keeps ticks on the same days while the view moves by a day', () => {
    const first = timeAxis({ from: dayNumber('2026-01-01'), to: dayNumber('2026-12-31') }, 720).map((tick) => tick.day)
    const moved = timeAxis({ from: dayNumber('2026-01-02'), to: dayNumber('2027-01-01') }, 720).map((tick) => tick.day)
    expect(moved.slice(0, 5)).toEqual(first.slice(1))
  })
})

describe('downsample', () => {
  const points: Point[] = Array.from({ length: 10_000 }, (_, index) => ({ x: index, y: index === 4321 ? 0 : index === 7000 ? 900 : 500 }))

  it('keeps a peak of one point among thousands', () => {
    expect(downsample(points, 100).some((point) => point.x === 4321)).toBe(true)
  })

  it('keeps a trough of one point among thousands', () => {
    expect(downsample(points, 100).some((point) => point.x === 7000)).toBe(true)
  })

  it('keeps at most four points a column', () => {
    expect(downsample(points, 100).length).toBeLessThanOrEqual(400)
  })

  it('keeps the first and the last point', () => {
    const kept = downsample(points, 100)
    expect([kept[0].x, kept[kept.length - 1].x]).toEqual([0, 9999])
  })

  it('keeps the points in order', () => {
    const kept = downsample(points, 100)
    expect(kept.every((point, index) => index === 0 || point.x > kept[index - 1].x)).toBe(true)
  })

  it('returns every point of a run already short enough', () => {
    expect(downsample(points.slice(0, 300), 100)).toHaveLength(300)
  })
})

describe('the paths', () => {
  const run = [
    { x: 0, y: 10 },
    { x: 5, y: 4 },
  ]

  it('draws a line through a run', () => {
    expect(linePath([run])).toBe('M0 10L5 4')
  })

  it('starts each run afresh, joining none', () => {
    expect(linePath([run, [{ x: 20, y: 1 }]])).toBe('M0 10L5 4M20 1')
  })

  it('closes an area down to the baseline', () => {
    expect(areaPath([run], 20)).toBe('M0 10L5 4L5 20L0 20Z')
  })

  it('draws nothing for no points', () => {
    expect(linePath([[]])).toBe('')
  })
})

describe('runsOf', () => {
  it('breaks a run where a value is missing', () => {
    expect(runsOf([1, null, 3, 4], (value, index) => ({ x: index, y: value })).map((run) => run.length)).toEqual([1, 2])
  })

  it('has no run for values that are all missing', () => {
    expect(runsOf([null, null], (value, index) => ({ x: index, y: value }))).toEqual([])
  })
})
