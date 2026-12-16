import { describe, expect, it } from '@hyperfrontend/testing'
import { printable } from './printable'

describe('printable', () => {
  it('leaves text that only shows itself as it is', () => {
    expect(printable('request path="/a b" naïve 漢字 🐟 \\u001b')).toBe('request path="/a b" naïve 漢字 🐟 \\u001b')
  })

  it.each([
    ['an escape sequence', '\u001b[2J', '\\u{1b}[2J'],
    ['a title written with a bell', '\u001b]0;x\u0007', '\\u{1b}]0;x\\u{7}'],
    ['a carriage return and a line feed', 'a\r\nb', 'a\\u{d}\\u{a}b'],
    ['a tab and a backspace', '\t\b', '\\u{9}\\u{8}'],
    ['a delete', '\u007f', '\\u{7f}'],
    ['the eight-bit control sequence introducer', '\u009b2J', '\\u{9b}2J'],
    ['an override of the reading direction', '\u202etxt', '\\u{202e}txt'],
    ['a zero-width joiner and a byte order mark', '\u200d\ufeff', '\\u{200d}\\u{feff}'],
    ['a line and a paragraph separator', '\u2028\u2029', '\\u{2028}\\u{2029}'],
    ['half of a pair', '\ud800', '\\u{d800}'],
    ['a tag character beyond the first plane', '\u{e0041}', '\\u{e0041}'],
  ])('writes %s as code points', (_name, text, expected) => {
    expect(printable(text)).toBe(expected)
  })
})
