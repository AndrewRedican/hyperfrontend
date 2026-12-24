import type { Spans } from './paint'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import {
  BACKSLASH,
  BACKTICK,
  CLOSE_BRACE,
  CLOSE_BRACKET,
  CLOSE_PAREN,
  DOLLAR,
  DOT,
  DOUBLE,
  FEED,
  isDigit,
  isSpace,
  isUpper,
  isWord,
  isWordStart,
  lineEnd,
  OPEN_BRACE,
  OPEN_BRACKET,
  quotedEnd,
  SINGLE,
  SLASH,
  STAR,
} from './chars'
import { emptySpans, mark } from './paint'

const KEYWORDS = /*#__PURE__*/ createSet(
  /*#__PURE__*/ (
    'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for ' +
    'from function if implements import in instanceof interface keyof let namespace new of override private protected public readonly ' +
    'return satisfies static super switch this throw try type typeof var void while with yield'
  ).split(' ')
)

const LITERALS = /*#__PURE__*/ createSet(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'])

// note: The keywords whose next name is the one being declared.
const DECLARERS = /*#__PURE__*/ createSet(['function', 'class', 'interface', 'type', 'enum', 'namespace'])

/**
 * Finds where a regular expression that starts at a slash ends: after the slash that closes it and its flags, a slash inside a class or
 * after a backslash closing nothing.
 *
 * @param text - The source being read.
 * @param from - The position of the opening slash.
 * @returns The position after the expression, or -1 when its line ends before it closes.
 */
function regexEnd(text: string, from: number): number {
  let inClass = false
  let at = from + 1
  while (at < text.length) {
    const code = text.charCodeAt(at)
    if (code === FEED) return -1
    if (code === BACKSLASH) at += 1
    else if (code === OPEN_BRACKET) inClass = true
    else if (code === CLOSE_BRACKET) inClass = false
    else if (code === SLASH && !inClass) {
      at += 1
      while (isWord(text.charCodeAt(at))) at += 1
      return at
    }
    at += 1
  }
  return -1
}

/**
 * Reads TypeScript or JavaScript into pieces: comments, quoted texts, templates with what they interpolate, regular expressions, numbers,
 * keywords and the names that are declared or start with a capital. It reads each character a bounded number of times and judges
 * nothing: text that is no program is still cut into pieces.
 *
 * @param text - The file's text.
 * @returns Its pieces.
 *
 * @example A declaration
 * ```typescript
 * lexCode('const n = 1 // one')
 * // => { kinds: ['k', '', 'n', '', 'c'], ends: [5, 10, 11, 12, 18] }
 * ```
 */
export function lexCode(text: string): Spans {
  const spans = emptySpans()
  const { length } = text
  // note: for each template whose interpolation is being read, how many braces are open inside it
  const templates: number[] = []
  let at = 0
  let regexAllowed = true
  let declares = false
  let afterDot = false
  // note: the end of a line on which a slash was found to close no regular expression, so that no later slash of it is tried again
  let noRegexUntil = -1
  const template = (from: number): number => {
    let index = from
    while (index < length) {
      const code = text.charCodeAt(index)
      if (code === BACKTICK) {
        mark(spans, 's', index + 1)
        return index + 1
      }
      if (code === DOLLAR && text.charCodeAt(index + 1) === OPEN_BRACE) {
        mark(spans, 's', index + 2)
        templates.push(0)
        return index + 2
      }
      index += code === BACKSLASH ? 2 : 1
    }
    mark(spans, 's', length)
    return length
  }
  while (at < length) {
    const code = text.charCodeAt(at)
    const next = text.charCodeAt(at + 1)
    if (isSpace(code)) {
      at += 1
    } else if (code === SLASH && next === SLASH) {
      mark(spans, '', at)
      at = lineEnd(text, at)
      mark(spans, 'c', at)
    } else if (code === SLASH && next === STAR) {
      const close = text.indexOf('*/', at + 2)
      mark(spans, '', at)
      at = close === -1 ? length : close + 2
      mark(spans, 'c', at)
    } else if (code === SLASH) {
      const end = regexAllowed && at > noRegexUntil ? regexEnd(text, at) : -1
      mark(spans, '', at)
      if (end === -1) {
        if (regexAllowed && at > noRegexUntil) noRegexUntil = lineEnd(text, at)
        at += 1
        regexAllowed = true
      } else {
        at = end
        mark(spans, 's', at)
        regexAllowed = false
      }
    } else if (code === SINGLE || code === DOUBLE) {
      mark(spans, '', at)
      at = quotedEnd(text, at, length)
      mark(spans, 's', at)
      regexAllowed = false
    } else if (code === BACKTICK) {
      mark(spans, '', at)
      at = template(at + 1)
      regexAllowed = false
    } else if (isDigit(code) || (code === DOT && isDigit(next))) {
      mark(spans, '', at)
      while (isWord(text.charCodeAt(at)) || text.charCodeAt(at) === DOT) at += 1
      mark(spans, 'n', at)
      regexAllowed = false
    } else if (isWordStart(code)) {
      const start = at
      while (isWord(text.charCodeAt(at))) at += 1
      const word = text.slice(start, at)
      const keyword = !afterDot && KEYWORDS.has(word)
      mark(spans, '', start)
      mark(spans, keyword ? 'k' : LITERALS.has(word) ? 'n' : declares || isUpper(code) ? 'd' : '', at)
      declares = keyword && DECLARERS.has(word)
      regexAllowed = keyword
      afterDot = false
      continue
    } else if (code === CLOSE_BRACE && templates.length > 0 && templates[templates.length - 1] === 0) {
      templates.pop()
      mark(spans, '', at)
      at = template(at + 1)
      regexAllowed = false
    } else {
      if (templates.length > 0 && (code === OPEN_BRACE || code === CLOSE_BRACE))
        templates[templates.length - 1] = (templates[templates.length - 1] as number) + (code === OPEN_BRACE ? 1 : -1)
      at += 1
      regexAllowed = code !== CLOSE_PAREN && code !== CLOSE_BRACKET && code !== CLOSE_BRACE
      declares = false
    }
    afterDot = code === DOT && !isDigit(next)
  }
  return spans
}
