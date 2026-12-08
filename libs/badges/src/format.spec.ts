import { describe, expect, it } from '@hyperfrontend/testing'
import { coverageGround, formatBytes, formatCount, formatCoverage } from './format'

describe('formatCount', () => {
  it('writes a count below a thousand as it is', () => {
    expect([0, 7, 999].map(formatCount)).toEqual(['0', '7', '999'])
  })

  it('writes one decimal below ten of a prefix where the decimal is not zero', () => {
    expect([1050, 1200, 9940, 1_200_000, 2_500_000_000].map(formatCount)).toEqual(['1.1k', '1.2k', '9.9k', '1.2M', '2.5G'])
  })

  it('writes a whole figure where the decimal is zero or the figure is ten or more', () => {
    expect([1000, 1020, 12_000, 999_499, 3_000_000_000_000, 9_007_199_254_740_991].map(formatCount)).toEqual([
      '1k',
      '1k',
      '12k',
      '999k',
      '3T',
      '9P',
    ])
  })

  it('moves to the next prefix where rounding reaches a thousand', () => {
    expect([999_500, 999_999_999].map(formatCount)).toEqual(['1M', '1G'])
  })
})

describe('formatBytes', () => {
  it('writes a size below a thousand bytes in bytes', () => {
    expect([0, 999].map(formatBytes)).toEqual(['0 B', '999 B'])
  })

  it('writes a larger size in decimal units with three significant digits', () => {
    expect([1000, 52_418, 123_456, 29_140_327, 162_229_092_000].map(formatBytes)).toEqual([
      '1.00 kB',
      '52.4 kB',
      '123 kB',
      '29.1 MB',
      '162 GB',
    ])
  })

  it('moves to the next unit where three digits would round to a thousand', () => {
    expect([999_499, 999_500, 999_600_000_000_000].map(formatBytes)).toEqual(['999 kB', '1.00 MB', '1.00 PB'])
  })
})

describe('formatCoverage', () => {
  it('floors a share short of complete to one decimal', () => {
    expect([formatCoverage(9839, 10000), formatCoverage(9999, 10000), formatCoverage(98, 100), formatCoverage(0, 3)]).toEqual([
      '98.3%',
      '99.9%',
      '98.0%',
      '0.0%',
    ])
  })

  it('writes 100% only when every line is covered', () => {
    expect([formatCoverage(7, 7), formatCoverage(2_147_483_646, 2_147_483_647)]).toEqual(['100%', '99.9%'])
  })
})

describe('coverageGround', () => {
  it('colours each band from red to green', () => {
    expect([
      coverageGround(49, 100),
      coverageGround(50, 100),
      coverageGround(79, 100),
      coverageGround(80, 100),
      coverageGround(89, 100),
      coverageGround(90, 100),
      coverageGround(94, 100),
      coverageGround(95, 100),
      coverageGround(999, 1000),
      coverageGround(5, 5),
    ]).toEqual(['#dd4343', '#ea7233', '#ea7233', '#d8b800', '#d8b800', '#95991a', '#95991a', '#67ac09', '#67ac09', '#4b0'])
  })
})
