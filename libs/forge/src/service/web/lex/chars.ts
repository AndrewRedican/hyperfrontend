/* lint-disable workspace/lib-require-jsdoc-example */

/** The character codes the lexers name. */
export const TAB = 9
/** A line feed. */
export const FEED = 10
/** A carriage return. */
export const RETURN = 13
/** A space. */
export const SPACE = 32
/** The character code of a double quote. */
export const DOUBLE = 34
/** The character code of a number sign. */
export const HASH = 35
/** The character code of a dollar sign. */
export const DOLLAR = 36
/** The character code of a single quote. */
export const SINGLE = 39
/** The character code of an opening parenthesis. */
export const OPEN_PAREN = 40
/** The character code of a closing parenthesis. */
export const CLOSE_PAREN = 41
/** The character code of an asterisk. */
export const STAR = 42
/** The character code of a hyphen. */
export const DASH = 45
/** The character code of a full stop. */
export const DOT = 46
/** The character code of a forward slash. */
export const SLASH = 47
/** The character code of a colon. */
export const COLON = 58
/** The character code of an equals sign. */
export const EQUALS = 61
/** The character code of an opening square bracket. */
export const OPEN_BRACKET = 91
/** The character code of a backward slash. */
export const BACKSLASH = 92
/** The character code of a closing square bracket. */
export const CLOSE_BRACKET = 93
/** A backtick. */
export const BACKTICK = 96
/** The character code of an opening curly bracket. */
export const OPEN_BRACE = 123
/** The character code of a closing curly bracket. */
export const CLOSE_BRACE = 125

/**
 * Tells whether a character is a space, a tab or a line end.
 *
 * @param code - The character's code.
 * @returns `true` for white space.
 */
export function isSpace(code: number): boolean {
  return code === SPACE || code === TAB || code === FEED || code === RETURN
}

/**
 * Tells whether a character is a digit.
 *
 * @param code - The character's code.
 * @returns `true` for `0` to `9`.
 */
export function isDigit(code: number): boolean {
  return code >= 48 && code <= 57
}

/**
 * Tells whether a character is an upper-case letter of the alphabet.
 *
 * @param code - The character's code.
 * @returns `true` for `A` to `Z`.
 */
export function isUpper(code: number): boolean {
  return code >= 65 && code <= 90
}

/**
 * Tells whether a character may start a name: a letter, `_`, `$`, or anything past ASCII.
 *
 * @param code - The character's code.
 * @returns `true` for such a character.
 */
export function isWordStart(code: number): boolean {
  return isUpper(code) || (code >= 97 && code <= 122) || code === 95 || code === DOLLAR || code > 127
}

/**
 * Tells whether a character may continue a name: what may start one, or a digit.
 *
 * @param code - The character's code.
 * @returns `true` for such a character.
 */
export function isWord(code: number): boolean {
  return isWordStart(code) || isDigit(code)
}

/**
 * Finds where the line a position is on ends.
 *
 * @param text - The source being read.
 * @param from - A position in it.
 * @returns The position of the line feed, or the text's length on its last line.
 */
export function lineEnd(text: string, from: number): number {
  const feed = text.indexOf('\n', from)
  return feed === -1 ? text.length : feed
}

/**
 * Finds where a quoted text ends: after its closing quote, at the end of its line when it is never closed, a backslash taking the
 * character after it.
 *
 * @param text - The source being read.
 * @param from - The position of the opening quote.
 * @param stop - Where the search ends at the latest.
 * @returns The position after the quoted text.
 */
export function quotedEnd(text: string, from: number, stop: number): number {
  const quote = text.charCodeAt(from)
  let at = from + 1
  while (at < stop) {
    const code = text.charCodeAt(at)
    if (code === FEED) return at
    if (code === quote) return at + 1
    at += code === BACKSLASH ? 2 : 1
  }
  return stop
}

/**
 * Finds a text within one stretch of another, so that a search on a line never reads past the line.
 *
 * @param text - The source being read.
 * @param needle - What is looked for.
 * @param from - Where the stretch starts.
 * @param end - Where it ends.
 * @returns The position of the first occurrence that lies whole within the stretch, or -1.
 */
export function within(text: string, needle: string, from: number, end: number): number {
  const found = text.slice(from, end).indexOf(needle)
  return found === -1 ? -1 : from + found
}
