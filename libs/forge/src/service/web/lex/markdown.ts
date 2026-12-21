import type { Spans } from './paint'
import { BACKTICK, DASH, HASH, isDigit, lineEnd, SPACE, STAR, within } from './chars'
import { emptySpans, mark } from './paint'

// note: The longest run of backticks whose closing run is looked for on a line.
const MOST_TICKS = 8

/**
 * Counts how often a character repeats from a position.
 *
 * @param text - The source being read.
 * @param from - The position of the first.
 * @param end - Where the count stops at the latest.
 * @returns The length of the run.
 */
function run(text: string, from: number, end: number): number {
  const code = text.charCodeAt(from)
  let at = from
  while (at < end && text.charCodeAt(at) === code) at += 1
  return at - from
}

/**
 * Reads Markdown's source into pieces a line at a time: headings, fenced code and its fences, the markers of lists and quotations, code
 * between backticks, the target of a link, and comments.
 *
 * @param text - The file's text.
 * @returns Its pieces.
 *
 * @example A heading and a list item with code
 * ```typescript
 * lexMarkdown('# Use\n- run `x`')
 * // => { kinds: ['d', '', 'p', '', 's'], ends: [5, 6, 7, 12, 15] }
 * ```
 */
export function lexMarkdown(text: string): Spans {
  const spans = emptySpans()
  const { length } = text
  // note: the fence that closes the code being read, as its character and its length, or nothing outside one
  let fence = 0
  let fenceLength = 0
  let commented = false
  let start = 0
  const inline = (from: number, end: number): void => {
    // note: once nothing closes a link's target on a line, nothing later on the line does either, and it is not looked for again
    let unclosed = false
    let at = from
    while (at < end) {
      const code = text.charCodeAt(at)
      if (commented || text.startsWith('<!--', at)) {
        const close = within(text, '-->', at, end)
        mark(spans, '', at)
        commented = close === -1
        at = commented ? end : close + 3
        mark(spans, 'c', at)
      } else if (code === BACKTICK) {
        const ticks = run(text, at, end)
        // why: a run longer than code is ever fenced with on a line is not searched for, which bounds the searches a line can ask for
        const close = ticks > MOST_TICKS ? -1 : within(text, '`'.repeat(ticks), at + ticks, end)
        mark(spans, '', at)
        at = close === -1 ? at + ticks : close + ticks
        mark(spans, close === -1 ? '' : 's', at)
      } else if (code === 93 && text.charCodeAt(at + 1) === 40 && !unclosed) {
        const close = within(text, ')', at + 2, end)
        unclosed = close === -1
        mark(spans, '', at + 1)
        at = unclosed ? at + 2 : close + 1
        mark(spans, unclosed ? '' : 's', at)
      } else at += 1
    }
  }
  while (start < length) {
    const end = lineEnd(text, start)
    let at = start
    while (at < end && at - start < 3 && text.charCodeAt(at) === SPACE) at += 1
    const code = text.charCodeAt(at)
    const repeats = at < end ? run(text, at, end) : 0
    if (fence !== 0) {
      const closes = code === fence && repeats >= fenceLength && text.slice(at + repeats, end).trim() === ''
      mark(spans, closes ? 'p' : 's', end)
      if (closes) fence = 0
    } else if (commented) inline(start, end)
    else if ((code === BACKTICK || code === 126) && repeats >= 3) {
      fence = code
      fenceLength = repeats
      mark(spans, '', at)
      mark(spans, 'p', end)
    } else if (code === HASH && repeats <= 6 && (at + repeats === end || text.charCodeAt(at + repeats) === SPACE)) {
      mark(spans, '', at)
      mark(spans, 'd', end)
    } else {
      let marker = at
      if (code === 62) marker = at + 1
      else if ((code === DASH || code === STAR || code === 43) && text.charCodeAt(at + 1) === SPACE) marker = at + 1
      else if (isDigit(code)) {
        let digits = at
        while (digits < end && isDigit(text.charCodeAt(digits))) digits += 1
        if ((text.charCodeAt(digits) === 46 || text.charCodeAt(digits) === 41) && text.charCodeAt(digits + 1) === SPACE) marker = digits + 1
      }
      mark(spans, '', at)
      mark(spans, 'p', marker)
      inline(marker, end)
    }
    mark(spans, '', end + 1)
    start = end + 1
  }
  return spans
}
