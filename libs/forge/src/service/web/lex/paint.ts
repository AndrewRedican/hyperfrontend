import { escapeHtml } from '../html'
import { FEED, RETURN } from './chars'

/** What a piece of a file's text is: a keyword, a text between quotes, a number, a comment, a declared name, punctuation, or nothing in particular. */
export type Kind = 'k' | 's' | 'n' | 'c' | 'd' | 'p' | ''

/** A file's text cut into pieces, each from the end of the one before it. */
export interface Spans {
  /** What each piece is. */
  readonly kinds: Kind[]
  /** Where each piece ends. */
  readonly ends: number[]
}

/** Reads a text into pieces. It never fails and never looks back: what it cannot place is nothing in particular. */
export type Lexer = (text: string) => Spans

/**
 * Starts an empty run of pieces.
 *
 * @returns The run.
 *
 * @example Marking a keyword of five characters
 * ```typescript
 * const spans = emptySpans()
 * mark(spans, 'k', 5)
 * ```
 */
export function emptySpans(): Spans {
  return { kinds: [], ends: [] }
}

/**
 * Adds a piece that runs from the end of the last one. A piece of the same kind as the last one extends it, and one that ends where the
 * last one did adds nothing.
 *
 * @param spans - The run.
 * @param kind - What the piece is.
 * @param end - Where it ends.
 *
 * @example A keyword and the space after it
 * ```typescript
 * mark(spans, 'k', 5)
 * mark(spans, '', 6)
 * ```
 */
export function mark(spans: Spans, kind: Kind, end: number): void {
  const last = spans.ends.length - 1
  if (last >= 0 && end <= (spans.ends[last] as number)) return
  if (last >= 0 && spans.kinds[last] === kind) spans.ends[last] = end
  else {
    spans.kinds.push(kind)
    spans.ends.push(end)
  }
}

/**
 * Writes a text as lines of HTML, each piece that is something in an element of its kind's class. A piece that runs over several lines
 * is closed at the end of each and opened again, so every line stands alone.
 *
 * @param text - The file's text.
 * @param spans - Its pieces; what follows the last is nothing in particular.
 * @returns The lines, without their line ends.
 *
 * @example A comment over two lines
 * ```typescript
 * paint('/* a\n b *\/', { kinds: ['c'], ends: [10] })
 * // => ['<span class="c">/* a</span>', '<span class="c"> b *\/</span>']
 * ```
 */
export function paint(text: string, spans: Spans): string[] {
  const lines: string[] = []
  let line = ''
  let start = 0
  const piece = (kind: Kind, end: number): void => {
    // why: a piece may end between the carriage return and the line feed of a line's end, and the return is no part of the line
    const stop = text.charCodeAt(end - 1) === RETURN && text.charCodeAt(end) === FEED ? end - 1 : end
    text
      .slice(start, stop)
      .split(/\r?\n/)
      .forEach((part, index) => {
        if (index > 0) {
          lines.push(line)
          line = ''
        }
        if (part !== '') line += kind === '' ? escapeHtml(part) : `<span class="${kind}">${escapeHtml(part)}</span>`
      })
    start = end
  }
  spans.ends.forEach((end, index) => piece(spans.kinds[index] as Kind, end))
  piece('', text.length)
  lines.push(line)
  return lines
}
