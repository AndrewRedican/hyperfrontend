import type { Spans } from './paint'
import { COLON, DASH, DOUBLE, isDigit, isSpace, isWord, isWordStart, lineEnd, quotedEnd, SINGLE, SLASH, STAR } from './chars'
import { emptySpans, mark } from './paint'

/**
 * Reads JSON into pieces, with the comments many settings files hold: a quoted text before a colon is a key, any other a text, and
 * numbers, `true`, `false` and `null` are values.
 *
 * @param text - The file's text.
 * @returns Its pieces.
 *
 * @example A member
 * ```typescript
 * lexJson('{"a": 1}')
 * // => { kinds: ['', 'd', '', 'n'], ends: [1, 4, 6, 7] }
 * ```
 */
export function lexJson(text: string): Spans {
  const spans = emptySpans()
  const { length } = text
  let at = 0
  while (at < length) {
    const code = text.charCodeAt(at)
    const next = text.charCodeAt(at + 1)
    mark(spans, '', at)
    if (code === DOUBLE || code === SINGLE) {
      const end = quotedEnd(text, at, length)
      let after = end
      while (isSpace(text.charCodeAt(after))) after += 1
      mark(spans, text.charCodeAt(after) === COLON ? 'd' : 's', end)
      at = end
    } else if (code === SLASH && next === SLASH) {
      at = lineEnd(text, at)
      mark(spans, 'c', at)
    } else if (code === SLASH && next === STAR) {
      const close = text.indexOf('*/', at + 2)
      at = close === -1 ? length : close + 2
      mark(spans, 'c', at)
    } else if (isDigit(code) || (code === DASH && isDigit(next))) {
      at += 1
      while (isWord(text.charCodeAt(at)) || text.charCodeAt(at) === 46 || text.charCodeAt(at) === 43 || text.charCodeAt(at) === DASH)
        at += 1
      mark(spans, 'n', at)
    } else if (isWordStart(code)) {
      const start = at
      while (isWord(text.charCodeAt(at))) at += 1
      mark(spans, ['true', 'false', 'null'].includes(text.slice(start, at)) ? 'n' : '', at)
    } else at += 1
  }
  return spans
}
