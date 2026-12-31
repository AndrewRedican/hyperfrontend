import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { printable, printableJson } from './printable'

describe('printable', () => {
  it('writes each character that acts on a terminal as its code point', () => {
    expect(printable('a\u001b[2J\u009b\u202e\n')).toBe('a\\u{1b}[2J\\u{9b}\\u{202e}\\u{a}')
  })
})

describe('printableJson', () => {
  it('writes the acting characters of JSON text as JSON escapes', () => {
    expect(printableJson('{"text":"a\u009b\u202e\u2028"}')).toBe('{"text":"a\\u009b\\u202e\\u2028"}')
  })

  it('writes a character outside the first plane as its two escapes, so the text is still the same JSON value', () => {
    expect(parse(printableJson('{"tag":"\u{e0041}"}'))).toEqual({ tag: '\u{e0041}' })
  })
})
