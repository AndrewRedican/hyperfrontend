import { describe, expect, it } from 'vitest'
import { bundledSizes, publishedSizes, readCompression, sizeOf, sumSizes } from './metrics'

describe('sizeOf', () => {
  it.each([
    ['none', 30],
    ['gzip', 20],
    ['brotli', 10],
  ] as const)('reads the figure of %s', (compression, figure) => {
    expect(sizeOf([30, 20, 10], compression)).toBe(figure)
  })
})

describe('bundledSizes', () => {
  it('orders minified, gzip and brotli as the compressions are ordered', () => {
    expect(bundledSizes({ min: 30, minBrotli: 10, minGzip: 20 })).toEqual([30, 20, 10])
  })
})

describe('publishedSizes', () => {
  it('reads a file as the tarball holds it', () => {
    expect(publishedSizes({ raw: 900, gzip: 300, brotli: 250 })).toEqual([900, 300, 250])
  })

  it('keeps the raw size of an executable in all three, since it has no compressed figure', () => {
    expect(publishedSizes({ raw: 5000, gzip: null, brotli: null })).toEqual([5000, 5000, 5000])
  })
})

describe('sumSizes', () => {
  it('adds figures compression by compression', () => {
    expect(
      sumSizes([
        [30, 20, 10],
        [3, 2, 1],
      ])
    ).toEqual([33, 22, 11])
  })

  it('sums nothing to nothing', () => {
    expect(sumSizes([])).toEqual([0, 0, 0])
  })
})

describe('readCompression', () => {
  it.each([
    ['gzip', 'gzip'],
    ['brotli', 'brotli'],
    ['none', 'none'],
    ['zstd', 'none'],
    [null, 'none'],
  ])('reads %s as %s', (value, compression) => {
    expect(readCompression(value)).toBe(compression)
  })
})
