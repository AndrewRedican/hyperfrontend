import { describe, expect, it } from 'vitest'
import { dayNumber, dayOf, periodDays, periodEnd, periodsBetween, periodStart } from './calendar'

describe('dayNumber and dayOf', () => {
  it('numbers the day after the epoch as one', () => {
    expect(dayNumber('1970-01-02')).toBe(1)
  })

  it('round-trips a day', () => {
    expect(dayOf(dayNumber('2026-12-27'))).toBe('2026-12-27')
  })
})

describe('periodStart', () => {
  it('leaves a day as it is', () => {
    expect(dayOf(periodStart(dayNumber('2026-09-10'), 'day'))).toBe('2026-09-10')
  })

  it('finds the Monday of a Thursday', () => {
    expect(dayOf(periodStart(dayNumber('2026-09-10'), 'week'))).toBe('2026-09-07')
  })

  it('keeps a Monday as its own week start', () => {
    expect(dayOf(periodStart(dayNumber('2026-09-07'), 'week'))).toBe('2026-09-07')
  })

  it('sends a Sunday back to the Monday before it', () => {
    expect(dayOf(periodStart(dayNumber('2026-09-13'), 'week'))).toBe('2026-09-07')
  })

  it('finds the first of the month', () => {
    expect(dayOf(periodStart(dayNumber('2026-09-10'), 'month'))).toBe('2026-09-01')
  })

  it('finds the first of the quarter', () => {
    expect(dayOf(periodStart(dayNumber('2026-09-10'), 'quarter'))).toBe('2026-07-01')
  })

  it('finds the first quarter across a year boundary', () => {
    expect(dayOf(periodStart(dayNumber('2027-02-15'), 'quarter'))).toBe('2027-01-01')
  })
})

describe('periodEnd', () => {
  it('ends a week on its Sunday', () => {
    expect(dayOf(periodEnd(dayNumber('2026-09-07'), 'week'))).toBe('2026-09-13')
  })

  it('ends February of a common year on the 28th', () => {
    expect(dayOf(periodEnd(dayNumber('2026-02-01'), 'month'))).toBe('2026-02-28')
  })

  it('ends February of a leap year on the 29th', () => {
    expect(dayOf(periodEnd(dayNumber('2028-02-01'), 'month'))).toBe('2028-02-29')
  })

  it('ends the fourth quarter on the last day of the year', () => {
    expect(dayOf(periodEnd(dayNumber('2026-10-01'), 'quarter'))).toBe('2026-12-31')
  })

  it('ends a day on itself', () => {
    expect(periodEnd(7, 'day')).toBe(7)
  })
})

describe('periodsBetween', () => {
  it('returns whole weeks that reach past both ends of the span', () => {
    const periods = periodsBetween(dayNumber('2026-09-09'), dayNumber('2026-09-15'), 'week')
    expect(periods.map((period) => [dayOf(period.start), dayOf(period.end)])).toEqual([
      ['2026-09-07', '2026-09-13'],
      ['2026-09-14', '2026-09-20'],
    ])
  })

  it('returns one period per day of a span of days', () => {
    expect(periodsBetween(10, 12, 'day')).toEqual([
      { start: 10, end: 10 },
      { start: 11, end: 11 },
      { start: 12, end: 12 },
    ])
  })

  it('is empty when the span ends before it starts', () => {
    expect(periodsBetween(12, 10, 'day')).toEqual([])
  })

  it('walks months across a year boundary', () => {
    expect(periodsBetween(dayNumber('2026-12-15'), dayNumber('2027-01-15'), 'month').map((period) => dayOf(period.start))).toEqual([
      '2026-12-01',
      '2027-01-01',
    ])
  })
})

describe('periodDays', () => {
  it('counts both ends', () => {
    expect(periodDays({ start: 10, end: 16 })).toBe(7)
  })
})
