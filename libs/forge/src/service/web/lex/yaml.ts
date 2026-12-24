import type { Spans } from './paint'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { COLON, DASH, DOUBLE, HASH, isDigit, lineEnd, quotedEnd, SINGLE, SPACE, within } from './chars'
import { emptySpans, mark } from './paint'

const WORDS = /*#__PURE__*/ createSet(['true', 'false', 'null', 'yes', 'no', 'on', 'off', '~'])

/**
 * Finds the colon that ends a key on a line: one followed by a space or the line's end, a quoted key read whole, a comment ending the
 * search.
 *
 * @param text - The source being read.
 * @param from - Where the key would start.
 * @param end - The line's end.
 * @returns The colon's position, or -1 for a line without a key.
 */
function keyEnd(text: string, from: number, end: number): number {
  const first = text.charCodeAt(from)
  // why: what starts with a number sign is a comment, whatever colon it holds
  if (first === HASH) return -1
  let at = first === DOUBLE || first === SINGLE ? quotedEnd(text, from, end) : from
  while (at < end) {
    const code = text.charCodeAt(at)
    const next = at + 1 === end ? SPACE : text.charCodeAt(at + 1)
    if (code === COLON && (next === SPACE || next === 13)) return at
    if (code === SPACE && next === HASH) return -1
    at += 1
  }
  return -1
}

/**
 * Reads YAML into pieces a line at a time: comments, keys, quoted and plain values, numbers and the words that are values, anchors,
 * aliases and tags, and the lines of a block a `|` or a `>` opens.
 *
 * @param text - The file's text.
 * @returns Its pieces.
 *
 * @example A key and its value
 * ```typescript
 * lexYaml('port: 8080 # local')
 * // => { kinds: ['d', 'p', '', 'n', '', 'c'], ends: [4, 5, 6, 10, 11, 18] }
 * ```
 */
export function lexYaml(text: string): Spans {
  const spans = emptySpans()
  const { length } = text
  // note: the indentation of the key whose block is being read, or -1 outside one
  let block = -1
  let start = 0
  const value = (from: number, end: number, indent: number): void => {
    let at = from
    while (at < end) {
      const code = text.charCodeAt(at)
      if (code === SPACE) {
        at += 1
        continue
      }
      mark(spans, '', at)
      if (code === HASH) return mark(spans, 'c', end)
      if (code === 38 || code === 42 || code === 33) {
        // how: an anchor, an alias or a tag runs to the next space, and what follows it is the value
        while (at < end && text.charCodeAt(at) !== SPACE) at += 1
        mark(spans, 'k', at)
      } else if (code === DOUBLE || code === SINGLE) {
        at = quotedEnd(text, at, end)
        mark(spans, 's', at)
      } else {
        const comment = within(text, ' #', at, end)
        const stop = comment === -1 ? end : comment
        const plain = text.slice(at, stop).trim()
        if (/^[|>][+-]?[0-9]?[+-]?$/.test(plain)) {
          block = indent
          mark(spans, 'p', stop)
        } else
          mark(
            spans,
            WORDS.has(plain.toLowerCase()) || isDigit(code) || (code === DASH && isDigit(text.charCodeAt(at + 1))) ? 'n' : 's',
            stop
          )
        at = stop
      }
    }
  }
  while (start < length) {
    const end = lineEnd(text, start)
    let at = start
    while (at < end && text.charCodeAt(at) === SPACE) at += 1
    const indent = at - start
    if (block !== -1 && (at === end || indent > block)) mark(spans, 's', end)
    else {
      block = -1
      mark(spans, '', at)
      if (text.startsWith('---', at) || text.startsWith('...', at)) mark(spans, 'p', at + 3)
      else {
        while (text.charCodeAt(at) === DASH && (at + 1 >= end || text.charCodeAt(at + 1) === SPACE)) {
          mark(spans, 'p', at + 1)
          at += 1
          while (at < end && text.charCodeAt(at) === SPACE) at += 1
        }
        const colon = keyEnd(text, at, end)
        if (colon !== -1) {
          mark(spans, '', at)
          mark(spans, 'd', colon)
          mark(spans, 'p', colon + 1)
          at = colon + 1
        }
        value(at, end, indent)
      }
    }
    mark(spans, '', end + 1)
    start = end + 1
  }
  return spans
}
