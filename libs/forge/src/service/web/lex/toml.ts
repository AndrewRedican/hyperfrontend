import type { Spans } from './paint'
import { DASH, DOUBLE, EQUALS, HASH, isDigit, isWord, lineEnd, OPEN_BRACKET, quotedEnd, SINGLE, SPACE, TAB, within } from './chars'
import { emptySpans, mark } from './paint'

/**
 * Reads TOML into pieces a line at a time: comments, table headers, keys, texts on one line or over several, numbers, dates and the
 * words that are values.
 *
 * @param text - The file's text.
 * @returns Its pieces.
 *
 * @example A table and a member
 * ```typescript
 * lexToml('[server]\nport = 8080')
 * // => { kinds: ['k', '', 'd', '', 'p', '', 'n'], ends: [8, 9, 13, 14, 15, 16, 20] }
 * ```
 */
export function lexToml(text: string): Spans {
  const spans = emptySpans()
  const { length } = text
  // note: the three quotes that close the text being read over several lines, or the empty text outside one
  let closing = ''
  let start = 0
  const values = (from: number, end: number): void => {
    let at = from
    while (at < end) {
      const code = text.charCodeAt(at)
      mark(spans, '', at)
      if (code === HASH) {
        at = end
        mark(spans, 'c', at)
      } else if (text.startsWith('"""', at) || text.startsWith("'''", at)) {
        const close = within(text, text.slice(at, at + 3), at + 3, end)
        if (close === -1) {
          closing = text.slice(at, at + 3)
          at = end
        } else at = close + 3
        mark(spans, 's', at)
      } else if (code === DOUBLE || code === SINGLE) {
        at = quotedEnd(text, at, end)
        mark(spans, 's', at)
      } else if (isWord(code) || code === DASH || code === 43) {
        const first = at
        while (at < end && (isWord(text.charCodeAt(at)) || [DASH, 43, 46, 58].includes(text.charCodeAt(at)))) at += 1
        const word = text.slice(first, at)
        mark(spans, isDigit(code) || code === DASH || code === 43 || ['true', 'false', 'inf', 'nan'].includes(word) ? 'n' : '', at)
      } else at += 1
    }
  }
  while (start < length) {
    const end = lineEnd(text, start)
    let at = start
    if (closing !== '') {
      const close = within(text, closing, start, end)
      if (close === -1) mark(spans, 's', end)
      else {
        mark(spans, 's', close + 3)
        closing = ''
        values(close + 3, end)
      }
    } else {
      while (at < end && (text.charCodeAt(at) === SPACE || text.charCodeAt(at) === TAB)) at += 1
      mark(spans, '', at)
      if (text.charCodeAt(at) === OPEN_BRACKET) {
        const close = text.slice(at, end).lastIndexOf(']')
        at = close === -1 ? end : at + close + 1
        mark(spans, 'k', at)
        values(at, end)
      } else {
        let equals = at
        while (equals < end && text.charCodeAt(equals) !== EQUALS && text.charCodeAt(equals) !== HASH) {
          const code = text.charCodeAt(equals)
          equals = code === DOUBLE || code === SINGLE ? quotedEnd(text, equals, end) : equals + 1
        }
        if (equals < end && text.charCodeAt(equals) === EQUALS) {
          mark(spans, 'd', at + text.slice(at, equals).trimEnd().length)
          mark(spans, '', equals)
          mark(spans, 'p', equals + 1)
          at = equals + 1
        }
        values(at, end)
      }
    }
    mark(spans, '', end + 1)
    start = end + 1
  }
  return spans
}
