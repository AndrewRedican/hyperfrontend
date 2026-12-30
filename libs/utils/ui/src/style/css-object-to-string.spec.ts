import type { Style } from './style.model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { cssObjectToString } from './css-object-to-string'

describe('cssObjectToString', () => {
  it('converts CSS object to valid CSS string', () => {
    expect(cssObjectToString({ backgroundColor: 'red', fontSize: '16px' })).toEqual('background-color: red; font-size: 16px; ')
  })

  it('handles CSS values explicity passed as empty strings', () => {
    expect(cssObjectToString({ content: '' })).toEqual(`content: ''; `)
  })

  it('skips properties whose value is undefined or null', () => {
    expect(cssObjectToString({ color: 'red', margin: undefined, padding: null } as unknown as Style)).toEqual('color: red; ')
  })

  it('writes a number value as it is', () => {
    expect(cssObjectToString({ zIndex: 10 } as unknown as Style)).toEqual('z-index: 10; ')
  })

  it('throws for a value that is neither a string nor a number', () => {
    expect(() => cssObjectToString({ color: { r: 1 } } as unknown as Style)).toThrow('The value of "color" must be a string or a number.')
  })

  it.each([
    ['url("data:image/svg+xml;utf8,<svg/>")', 'a semicolon in a string'],
    ['url(data:image/png;base64,AAAA)', 'a semicolon in parentheses'],
    ['"}"', 'a brace in a string'],
    ["'it\\'s'", 'an escaped quote in a string'],
    ['\\}', 'an escaped brace outside a string'],
    ['"a" "b"\n"c"', 'a line break between strings'],
  ])('keeps the value %p, with %s', (value: string) => {
    expect(cssObjectToString({ content: value })).toEqual(`content: ${value}; `)
  })

  it.each([
    ['red; } body { display: none', 'a semicolon and a brace'],
    ['red}', 'a closing brace'],
    ['red; color: blue', 'a semicolon outside a string'],
    ['a) ; b', 'a semicolon after an unbalanced parenthesis'],
    ['"open', 'an unclosed string'],
    ['"one\ntwo"', 'a line break inside a string'],
    ['red\\', 'a trailing backslash'],
  ])('rejects the value %p, with %s', (value: string) => {
    expect(() => cssObjectToString({ color: value })).toThrow('The value of "color" could end its declaration')
  })
})
