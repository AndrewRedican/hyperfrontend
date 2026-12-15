// note: Every character that does something other than show itself: the control characters of both blocks, the invisible formatting characters (joiners, marks and overrides of direction), the line and paragraph separators, and half of a pair.
const ACTING = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu

/**
 * Writes text so that a terminal only ever shows it. A stored line is text from outside, a path a scanner chose among it, so a character
 * that could move the cursor, set a title, clear the screen, end the line or turn the reading direction is written as its code point.
 *
 * @param text - The text, of any content.
 * @returns The text with each such character as `\u{...}`.
 *
 * @example A line that tries to clear the screen
 * ```typescript
 * printable('request path=\u001b[2J') // => 'request path=\\u{1b}[2J'
 * ```
 */
export function printable(text: string): string {
  return text.replace(ACTING, (character) => `\\u{${(character.codePointAt(0) as number).toString(16)}}`)
}
