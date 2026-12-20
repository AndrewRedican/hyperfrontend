import { create } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { byteStringOf, headerOf } from './headers'

const NAME = 'x-hub-signature-256'

describe('headerOf', () => {
  it.each([
    ['in lower case', 'x-hub-signature-256'],
    ['in mixed case', 'X-Hub-Signature-256'],
  ])('reads a Headers given the header %s', (_name, sent) => {
    expect(headerOf(new Headers({ [sent]: 'sha256=aa' }), NAME)).toBe('sha256=aa')
  })

  it('answers absent for a Headers without the header', () => {
    expect(headerOf(new Headers(), NAME)).toBe(undefined)
  })

  it('reads a header a Headers holds twice as the values joined', () => {
    const headers = new Headers()
    headers.append(NAME, 'sha256=aa')
    headers.append(NAME, 'sha256=bb')
    expect(headerOf(headers, NAME)).toBe('sha256=aa, sha256=bb')
  })

  it('answers unreadable for a lookup that answers neither text nor null', () => {
    expect(headerOf({ get: () => 5 }, NAME)).toBe(null)
  })

  it.each([
    ['lower', 'x-hub-signature-256'],
    ['upper', 'X-HUB-SIGNATURE-256'],
    ['mixed', 'X-Hub-Signature-256'],
  ])('reads a record whose name is in %s case', (_name, sent) => {
    expect(headerOf({ [sent]: 'sha256=aa' }, NAME)).toBe('sha256=aa')
  })

  it('answers absent for a record without the header', () => {
    expect(headerOf({ 'content-type': 'application/json' }, NAME)).toBe(undefined)
  })

  it('answers absent for a record whose header holds undefined', () => {
    expect(headerOf({ [NAME]: undefined }, NAME)).toBe(undefined)
  })

  it('answers unreadable for two keys that differ only in case', () => {
    expect(headerOf({ [NAME]: 'sha256=aa', 'X-Hub-Signature-256': 'sha256=aa' }, NAME)).toBe(null)
  })

  it('reads a list of one, as headersDistinct gives', () => {
    expect(headerOf({ [NAME]: ['sha256=aa'] }, NAME)).toBe('sha256=aa')
  })

  it.each([
    ['an empty list', []],
    ['a list of two', ['sha256=aa', 'sha256=bb']],
    ['a list of one number', [5]],
    ['a number', 5],
    ['null', null],
  ])('answers unreadable for %s', (_name, value) => {
    expect(headerOf({ [NAME]: value }, NAME)).toBe(null)
  })

  it('reads a record that holds a header named get as a record', () => {
    expect(headerOf({ get: 'a value', [NAME]: 'sha256=aa' }, NAME)).toBe('sha256=aa')
  })

  it('reads a record without a prototype, as @hyperfrontend/server gives', () => {
    const headers = create(null) as Record<string, string>
    headers[NAME] = 'sha256=aa'
    expect(headerOf(headers, NAME)).toBe('sha256=aa')
  })

  it.each([
    ['null', null],
    ['a text', 'x-hub-signature-256: sha256=aa'],
  ])('answers unreadable for %s as the headers', (_name, headers) => {
    expect(headerOf(headers, NAME)).toBe(null)
  })

  it('passes on what a lookup of the caller throws', () => {
    const failure = new Error('the headers were revoked')
    expect(() =>
      headerOf(
        {
          get: () => {
            throw failure
          },
        },
        NAME
      )
    ).toThrow(failure)
  })
})

describe('byteStringOf', () => {
  it('gives the bytes a header arrived as, one per character', () => {
    expect([...(byteStringOf('clÃ©-secrÃ¨te') ?? [])]).toEqual([...Buffer.from('clé-secrète', 'utf8')])
  })

  it('answers null for a character above U+00FF', () => {
    expect(byteStringOf('ł')).toBe(null)
  })
})
