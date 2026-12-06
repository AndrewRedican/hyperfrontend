import { describe, expect, it } from '@hyperfrontend/testing'
import { canonicalJson } from './canonical-json'

describe('canonicalJson', () => {
  it('writes the members of an object in ascending order, with no space', () => {
    expect(canonicalJson({ state: 'running', id: 'a', startedAt: 5 })).toBe('{"id":"a","startedAt":5,"state":"running"}')
  })

  it('writes the same text for the same content, whatever order its members were written in', () => {
    expect(canonicalJson({ b: { d: 1, c: [2, { f: 3, e: 4 }] }, a: null })).toBe(
      canonicalJson({ a: null, b: { c: [2, { e: 4, f: 3 }], d: 1 } })
    )
  })

  it('orders members as text, by code unit, where an object orders whole numbers first', () => {
    expect(canonicalJson({ 9: 'a', 10: 'b', Z: 'c', a: 'd', _: 'e' })).toBe('{"10":"b","9":"a","Z":"c","_":"e","a":"d"}')
  })

  it('keeps the items of a list in their order', () => {
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]')
  })

  it.each([
    ['null', null, 'null'],
    ['a truth value', true, 'true'],
    ['a number', 1.5, '1.5'],
    ['a number JSON cannot hold', Number.NaN, 'null'],
    ['a text, escaped as JSON escapes it', 'a "b"\n', '"a \\"b\\"\\n"'],
    ['an empty object', {}, '{}'],
    ['an empty list', [], '[]'],
    ['nothing', undefined, 'null'],
    ['a function', () => 1, 'null'],
  ])('writes %s', (_title, value, expected) => {
    expect(canonicalJson(value)).toBe(expected)
  })

  it('leaves out a member JSON cannot hold, and writes such an item as null', () => {
    expect(canonicalJson({ a: undefined, b: () => 1, c: Symbol('c'), d: [undefined, () => 1, 1] })).toBe('{"d":[null,null,1]}')
  })

  it('writes a key as JSON escapes it', () => {
    expect(canonicalJson({ 'a"b': 1 })).toBe('{"a\\"b":1}')
  })

  it('throws for a value JSON cannot write at all', () => {
    expect(() => canonicalJson({ a: 1n })).toThrow(TypeError)
  })
})
