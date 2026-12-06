import { describe, expect, it } from '@hyperfrontend/testing'
import {
  digestPrefixProblem,
  digestProblem,
  keyPrefixProblem,
  keyProblem,
  listQueryProblem,
  LONGEST_LIFETIME_MS,
  unknownMemberProblem,
  writeOptionsProblem,
} from './rules'

const INVALID = 'store-argument-invalid'
const CURSOR = 'store-cursor-invalid'

describe('unknownMemberProblem', () => {
  it.each([
    ['an object of known members only', { ttlMs: 1000 }],
    ['an object with no member', {}],
    ['undefined', undefined],
    ['null', null],
    ['text', 'ttl'],
    ['a number', 1000],
    ['an array with no element', []],
  ])('answers nothing for %s', (_label, value) => {
    expect(unknownMemberProblem(value, ['ttlMs'])).toBeNull()
  })

  it.each([
    ['a member that is not known', { ttl: 1000 }],
    ['a member that is not known beside one that is', { ttlMs: 1000, ttl: 1000 }],
    ['a member that is not known, set to undefined', { ttl: undefined }],
    ['a known name in another case', { ttlMS: 1000 }],
    ['an array with an element', [1000]],
  ])('refuses %s', (_label, value) => {
    expect(unknownMemberProblem(value, ['ttlMs'])).toBe(INVALID)
  })

  it('passes over a name the object inherits', () => {
    expect(unknownMemberProblem(Object.create({ ttl: 1000 }), ['ttlMs'])).toBeNull()
  })
})

describe('writeOptionsProblem', () => {
  it.each([
    ['no options', undefined],
    ['options that name nothing', {}],
    ['a ttlMs of 1', { ttlMs: 1 }],
    ['a ttlMs of ten years', { ttlMs: LONGEST_LIFETIME_MS }],
    ['null', null],
    ['text', 'forever'],
  ])('accepts %s', (_label, options) => {
    expect(writeOptionsProblem(options)).toBeNull()
  })

  it.each([
    ['a ttlMs of 0', { ttlMs: 0 }],
    ['a ttlMs that is text', { ttlMs: '1000' }],
    ['a member that is not ttlMs', { ttl: 1000 }],
    ['a member that is not ttlMs beside a ttlMs', { ttlMs: 1000, expiresAt: 1700000000000 }],
    ['a member that is not ttlMs, set to undefined', { ttl: undefined }],
  ])('refuses %s', (_label, options) => {
    expect(writeOptionsProblem(options)).toBe(INVALID)
  })
})

describe('listQueryProblem', () => {
  it.each([
    ['a query that names nothing', {}],
    ['a prefix, a cursor inside it and a limit', { prefix: 'a/', after: 'a/2', limit: 200 }],
  ])('accepts %s', (_label, query) => {
    expect(listQueryProblem(query, keyPrefixProblem, keyProblem)).toBeNull()
  })

  it.each([
    ['a prefix outside its rule', { prefix: 'a b' }],
    ['a limit of 0', { limit: 0 }],
    ['a member no query has', { perfix: 'a/' }],
    ['a member no query has beside one it has', { limit: 10, before: 'a/2' }],
    ['a member no query has, set to undefined', { cursor: undefined }],
  ])('refuses %s', (_label, query) => {
    expect(listQueryProblem(query, keyPrefixProblem, keyProblem)).toBe(INVALID)
  })

  it.each([
    ['a cursor outside the prefix', { prefix: 'a/', after: 'b/1' }],
    ['a cursor that is no key', { after: 'a b' }],
  ])('answers store-cursor-invalid for %s', (_label, query) => {
    expect(listQueryProblem(query, keyPrefixProblem, keyProblem)).toBe(CURSOR)
  })

  it('judges the prefix and the cursor by the rules it is given', () => {
    expect(listQueryProblem({ prefix: 'ab', after: 'ab'.repeat(32) }, digestPrefixProblem, digestProblem)).toBeNull()
  })

  it('names a member no query has ahead of a bad cursor', () => {
    expect(listQueryProblem({ cursor: 'a/2', after: 'a b' } as { after: string }, keyPrefixProblem, keyProblem)).toBe(INVALID)
  })
})
