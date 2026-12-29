import { describe, expect, it } from 'vitest'
import { dayNumber } from './calendar'
import {
  changeDirection,
  changeLabel,
  dayLabel,
  formatCompact,
  formatCount,
  formatMean,
  formatRatio,
  formatShare,
  formatSigned,
  periodLabel,
  shortName,
  shortPeriodLabel,
  spanLabel,
} from './format'
import { compare } from './growth'

const day = dayNumber

describe('dayLabel', () => {
  it('writes the year by default', () => {
    expect(dayLabel(day('2026-12-27'))).toBe('Dec 27, 2026')
  })

  it('leaves the year out when asked', () => {
    expect(dayLabel(day('2026-12-07'), false)).toBe('Dec 7')
  })
})

describe('spanLabel', () => {
  it('writes the month and the year once for a span inside a month', () => {
    expect(spanLabel(day('2026-12-21'), day('2026-12-27'))).toBe('Dec 21 – 27, 2026')
  })

  it('writes both months for a span across two', () => {
    expect(spanLabel(day('2026-11-30'), day('2026-12-06'))).toBe('Nov 30 – Dec 6, 2026')
  })

  it('writes both years for a span across two', () => {
    expect(spanLabel(day('2026-12-28'), day('2027-01-03'))).toBe('Dec 28, 2026 – Jan 3, 2027')
  })

  it('writes a span of one day as that day', () => {
    expect(spanLabel(day('2026-12-27'), day('2026-12-27'))).toBe('Dec 27, 2026')
  })
})

describe('periodLabel', () => {
  it('names a month', () => {
    expect(periodLabel({ start: day('2026-12-01'), end: day('2026-12-31') }, 'month')).toBe('December 2026')
  })

  it('names a quarter', () => {
    expect(periodLabel({ start: day('2026-10-01'), end: day('2026-12-31') }, 'quarter')).toBe('Q4 2026')
  })

  it('names a week by its days', () => {
    expect(periodLabel({ start: day('2026-12-21'), end: day('2026-12-27') }, 'week')).toBe('Dec 21 – 27, 2026')
  })

  it('names a day', () => {
    expect(periodLabel({ start: day('2026-12-27'), end: day('2026-12-27') }, 'day')).toBe('Dec 27, 2026')
  })
})

describe('shortPeriodLabel', () => {
  it('shortens a month', () => {
    expect(shortPeriodLabel({ start: day('2026-12-01'), end: day('2026-12-31') }, 'month')).toBe('Dec 2026')
  })

  it('shortens a quarter', () => {
    expect(shortPeriodLabel({ start: day('2026-01-01'), end: day('2026-03-31') }, 'quarter')).toBe('Q1 2026')
  })

  it('names a week by the day it starts', () => {
    expect(shortPeriodLabel({ start: day('2026-12-21'), end: day('2026-12-27') }, 'week')).toBe('Dec 21')
  })
})

describe('the figures', () => {
  it('separates thousands', () => {
    expect(formatCount(125175)).toBe('125,175')
  })

  it('compacts a large figure', () => {
    expect(formatCompact(125175)).toBe('125.2K')
  })

  it('keeps a decimal on a small mean', () => {
    expect(formatMean(41.286)).toBe('41.3')
  })

  it('rounds a large mean', () => {
    expect(formatMean(1234.58)).toBe('1,235')
  })

  it('rounds a share to a whole percent', () => {
    expect(formatShare(0.7496)).toBe('75%')
  })

  it('keeps a decimal on a share under one percent', () => {
    expect(formatShare(0.004)).toBe('0.4%')
  })

  it('writes a gain with a plus', () => {
    expect(formatSigned(84)).toBe('+84')
  })

  it('writes a loss with a minus sign', () => {
    expect(formatSigned(-1200)).toBe('−1,200')
  })

  it('writes no change without a sign', () => {
    expect(formatSigned(0)).toBe('0')
  })
})

describe('formatRatio', () => {
  it('writes growth as a signed percentage', () => {
    expect(formatRatio(0.25)).toBe('+25%')
  })

  it('keeps a decimal below ten percent', () => {
    expect(formatRatio(-0.041)).toBe('−4.1%')
  })

  it('writes tenfold growth as a multiple', () => {
    expect(formatRatio(12.44)).toBe('+12.4×')
  })

  it('writes no change without a sign', () => {
    expect(formatRatio(0)).toBe('0%')
  })
})

describe('changeLabel', () => {
  it('writes a comparable change as a percentage', () => {
    expect(changeLabel(compare(150, 120))).toBe('+25%')
  })

  it('writes a change against a small baseline as a count', () => {
    expect(changeLabel(compare(12, 4))).toBe('+8')
  })

  it('calls a figure with no baseline new', () => {
    expect(changeLabel(compare(12, null))).toBe('new')
  })

  it('calls a figure not yet whole partial', () => {
    expect(changeLabel(compare(null, 12))).toBe('partial')
  })
})

describe('changeDirection', () => {
  it('points up for a gain', () => {
    expect(changeDirection(compare(150, 120))).toBe('up')
  })

  it('points down for a loss', () => {
    expect(changeDirection(compare(100, 120))).toBe('down')
  })

  it('is flat for no movement', () => {
    expect(changeDirection(compare(120, 120))).toBe('flat')
  })

  it('points nowhere where nothing can be stated', () => {
    expect(changeDirection(compare(null, 120))).toBe('none')
  })
})

describe('shortName', () => {
  it('drops the scope', () => {
    expect(shortName('@hyperfrontend/features')).toBe('features')
  })
})
