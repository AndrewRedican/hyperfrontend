import { describe, expect, it } from '@hyperfrontend/testing'
import { asCount, asDirectory, asToken } from './environment'

describe('asCount', () => {
  it.each([
    ['600', 600],
    ['0', undefined],
    ['1000001', undefined],
    ['6e2', undefined],
    ['0600', undefined],
  ])('reads %s as %s', (raw, count) => {
    expect(asCount(1, 1000000).read(raw)).toBe(count)
  })
})

describe('asDirectory', () => {
  it('reads an absolute path as it is written', () => {
    expect(asDirectory().read('/data')).toBe('/data')
  })
})

describe('asToken', () => {
  it('keeps the token behind reveal', () => {
    expect(asToken().read('github_pat_abc')?.reveal()).toBe('github_pat_abc')
  })

  it('prints nothing of the token', () => {
    expect(String(asToken().read('github_pat_abc'))).toBe('[object Object]')
  })
})
