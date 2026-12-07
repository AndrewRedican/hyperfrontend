import { describe, expect, it } from '@hyperfrontend/testing'
import { asCount, asDirectory } from './environment'

describe('asCount', () => {
  it.each([
    ['500', 500],
    ['1', 1],
    ['100000', 100000],
    ['0', undefined],
    ['100001', undefined],
    ['5e2', undefined],
    ['0500', undefined],
    ['-5', undefined],
    ['', undefined],
  ])('reads %j', (raw, expected) => {
    expect(asCount(1, 100000).read(raw)).toBe(expected)
  })
})

describe('asDirectory', () => {
  it.each([
    ['/data', '/data'],
    ['data', undefined],
    ['./data', undefined],
  ])('reads %j', (raw, expected) => {
    expect(asDirectory().read(raw)).toBe(expected)
  })
})
