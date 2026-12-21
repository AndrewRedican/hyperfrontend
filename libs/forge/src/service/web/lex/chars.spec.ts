import { describe, expect, it } from '@hyperfrontend/testing'
import {
  BACKSLASH,
  BACKTICK,
  CLOSE_BRACE,
  CLOSE_BRACKET,
  CLOSE_PAREN,
  COLON,
  DASH,
  DOLLAR,
  DOT,
  DOUBLE,
  EQUALS,
  FEED,
  HASH,
  isDigit,
  isSpace,
  isUpper,
  isWord,
  isWordStart,
  lineEnd,
  OPEN_BRACE,
  OPEN_BRACKET,
  OPEN_PAREN,
  quotedEnd,
  RETURN,
  SINGLE,
  SLASH,
  SPACE,
  STAR,
  TAB,
  within,
} from './chars'

/**
 * Reads the code of a text's first character.
 *
 * @param character - A text of one character.
 * @returns Its code.
 */
function codeOf(character: string): number {
  return character.charCodeAt(0)
}

describe('the named character codes', () => {
  it.each([
    ['TAB', TAB, '\t'],
    ['FEED', FEED, '\n'],
    ['RETURN', RETURN, '\r'],
    ['SPACE', SPACE, ' '],
    ['DOUBLE', DOUBLE, '"'],
    ['HASH', HASH, '#'],
    ['DOLLAR', DOLLAR, '$'],
    ['SINGLE', SINGLE, "'"],
    ['OPEN_PAREN', OPEN_PAREN, '('],
    ['CLOSE_PAREN', CLOSE_PAREN, ')'],
    ['STAR', STAR, '*'],
    ['DASH', DASH, '-'],
    ['DOT', DOT, '.'],
    ['SLASH', SLASH, '/'],
    ['COLON', COLON, ':'],
    ['EQUALS', EQUALS, '='],
    ['OPEN_BRACKET', OPEN_BRACKET, '['],
    ['BACKSLASH', BACKSLASH, '\\'],
    ['CLOSE_BRACKET', CLOSE_BRACKET, ']'],
    ['BACKTICK', BACKTICK, '`'],
    ['OPEN_BRACE', OPEN_BRACE, '{'],
    ['CLOSE_BRACE', CLOSE_BRACE, '}'],
  ])('%s is the code of its character', (_name, code, character) => {
    expect(code).toBe(codeOf(character))
  })
})

describe('isSpace', () => {
  it.each([
    ['a space', ' '],
    ['a tab', '\t'],
    ['a line feed', '\n'],
    ['a carriage return', '\r'],
  ])('takes %s for white space', (_what, character) => {
    expect(isSpace(codeOf(character))).toBe(true)
  })

  it.each([
    ['a letter', 'a'],
    ['a digit', '0'],
    ['a space that does not break', '\u00a0'],
    ['a form feed', '\f'],
    ['the character of code zero', '\u0000'],
  ])('takes %s for no white space', (_what, character) => {
    expect(isSpace(codeOf(character))).toBe(false)
  })
})

describe('isDigit', () => {
  it.each(['0', '5', '9'])('takes %s for a digit', (character) => {
    expect(isDigit(codeOf(character))).toBe(true)
  })

  it.each([
    ['the character before 0', '/'],
    ['the character after 9', ':'],
    ['a letter', 'a'],
    ['a digit of another script', '٣'],
  ])('takes %s for no digit', (_what, character) => {
    expect(isDigit(codeOf(character))).toBe(false)
  })

  it('takes the code past the end of a text for no digit', () => {
    expect(isDigit(''.charCodeAt(0))).toBe(false)
  })
})

describe('isUpper', () => {
  it.each(['A', 'M', 'Z'])('takes %s for an upper-case letter', (character) => {
    expect(isUpper(codeOf(character))).toBe(true)
  })

  it.each([
    ['the character before A', '@'],
    ['the character after Z', '['],
    ['a lower-case letter', 'a'],
    ['an upper-case letter past the alphabet', 'É'],
  ])('takes %s for no upper-case letter', (_what, character) => {
    expect(isUpper(codeOf(character))).toBe(false)
  })
})

describe('isWordStart', () => {
  it.each([
    ['a lower-case letter', 'a'],
    ['the last lower-case letter', 'z'],
    ['an upper-case letter', 'A'],
    ['the last upper-case letter', 'Z'],
    ['an underscore', '_'],
    ['a dollar sign', '$'],
    ['a letter past ASCII', 'é'],
    ['the first character past ASCII', '\u0080'],
  ])('lets %s start a name', (_what, character) => {
    expect(isWordStart(codeOf(character))).toBe(true)
  })

  it.each([
    ['a digit', '7'],
    ['a hyphen', '-'],
    ['a space', ' '],
    ['the character before a', '`'],
    ['the character after z', '{'],
    ['the character before the underscore', '^'],
    ['the last character of ASCII', '\u007f'],
  ])('lets %s start no name', (_what, character) => {
    expect(isWordStart(codeOf(character))).toBe(false)
  })

  it('lets the code past the end of a text start no name', () => {
    expect(isWordStart(''.charCodeAt(0))).toBe(false)
  })
})

describe('isWord', () => {
  it.each([
    ['a letter', 'a'],
    ['a digit', '7'],
    ['an underscore', '_'],
    ['a dollar sign', '$'],
    ['a letter past ASCII', 'é'],
  ])('lets %s continue a name', (_what, character) => {
    expect(isWord(codeOf(character))).toBe(true)
  })

  it.each([
    ['a hyphen', '-'],
    ['a full stop', '.'],
    ['a space', ' '],
  ])('lets %s continue no name', (_what, character) => {
    expect(isWord(codeOf(character))).toBe(false)
  })
})

describe('lineEnd', () => {
  it('finds the line feed that ends the line a position is on', () => {
    expect(lineEnd('one\ntwo\nthree', 5)).toBe(7)
  })

  it('answers the position itself when it is at a line feed', () => {
    expect(lineEnd('one\ntwo', 3)).toBe(3)
  })

  it('answers the length of the text on its last line', () => {
    expect(lineEnd('one\ntwo', 4)).toBe(7)
  })

  it('answers zero for an empty text', () => {
    expect(lineEnd('', 0)).toBe(0)
  })
})

describe('quotedEnd', () => {
  it('ends a quoted text after its closing quote', () => {
    expect(quotedEnd('a "bc" d', 2, 8)).toBe(6)
  })

  it('closes a text only with the quote that opened it', () => {
    expect(quotedEnd(`'a "b" c' d`, 0, 11)).toBe(9)
  })

  it('lets a backslash take the quote after it', () => {
    expect(quotedEnd('"a\\"b" c', 0, 8)).toBe(6)
  })

  it('lets a backslash take the backslash after it, so that the next quote closes', () => {
    expect(quotedEnd('"a\\\\" c', 0, 7)).toBe(5)
  })

  it('ends a text that is never closed at the end of its line', () => {
    expect(quotedEnd('"abc\ndef"', 0, 9)).toBe(4)
  })

  it('ends a text that is never closed where the search stops', () => {
    expect(quotedEnd('"abc" "def', 6, 10)).toBe(10)
  })

  it('looks for no closing quote past where the search stops', () => {
    expect(quotedEnd('"abc"', 0, 3)).toBe(3)
  })

  it('never answers a position past where the search stops when a backslash ends the stretch', () => {
    expect(quotedEnd('"ab\\', 0, 4)).toBe(4)
  })
})

describe('within', () => {
  it('finds a text within a stretch, as a position in the whole text', () => {
    expect(within('ab cd ab cd', 'cd', 5, 11)).toBe(9)
  })

  it('finds the first occurrence in the stretch', () => {
    expect(within('ab ab ab', 'ab', 1, 8)).toBe(3)
  })

  it('finds a text that ends where the stretch does', () => {
    expect(within('one # two', '# two', 0, 9)).toBe(4)
  })

  it('finds nothing that starts past the stretch', () => {
    expect(within('one\ntwo #', '#', 0, 3)).toBe(-1)
  })

  it('finds nothing that only starts within the stretch', () => {
    expect(within('a -->', '-->', 0, 4)).toBe(-1)
  })

  it('finds nothing in a stretch without the text', () => {
    expect(within('abc', 'x', 0, 3)).toBe(-1)
  })
})
