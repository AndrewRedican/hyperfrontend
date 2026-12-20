import { describe, expect, it } from 'vitest'
import { formatChange, formatDay, formatShare, formatSize, headlineText } from './format'

describe('formatSize', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [1000, '1.00 kB'],
    [52418, '52.4 kB'],
    [999499, '999 kB'],
    [999500, '1.00 MB'],
    [29140327, '29.1 MB'],
    [5_300_000_000, '5.30 GB'],
  ])('writes %i bytes as %s', (bytes, text) => {
    expect(formatSize(bytes)).toBe(text)
  })
})

describe('formatShare', () => {
  it.each([
    [1, 3, '33%'],
    [1, 400, '<1%'],
    [0, 400, '0%'],
    [5, 0, '0%'],
    [400, 400, '100%'],
  ])('writes %i of %i as %s', (part, whole, text) => {
    expect(formatShare(part, whole)).toBe(text)
  })
})

describe('formatChange', () => {
  it.each([
    [1500, 1000, '+500 B'],
    [1000, 1500, '−500 B'],
    [7, 7, null],
    [7, null, null],
  ])('writes %s from %s as %s', (now, before, text) => {
    expect(formatChange(now, before, formatSize)).toBe(text)
  })
})

describe('headlineText', () => {
  it('writes one figure for a headline that names no smallest entry', () => {
    expect(headlineText({ kind: 'min', bytes: 52418, smallest: null })).toBe('52.4 kB')
  })

  it('writes the smallest entry to the largest where a headline names both', () => {
    expect(headlineText({ kind: 'min', bytes: 326997, smallest: 715 })).toBe('715 B – 327 kB')
  })
})

describe('formatDay', () => {
  it.each([
    ['2026-12-20T00:55:49.815Z', '20 Dec 2026'],
    ['2026-01-05', '5 Jan 2026'],
    ['2026-13-05T00:00:00.000Z', null],
    ['yesterday', null],
    [null, null],
  ])('writes %s as %s', (iso, text) => {
    expect(formatDay(iso)).toBe(text)
  })
})
