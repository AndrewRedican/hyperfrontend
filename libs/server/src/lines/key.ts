// note: No character of it is one `formatEvent` escapes, so a key stands in a line as it is and can be found there. The last four beside the letters are those of base64 and base64url.
const KEY = /^[A-Za-z0-9+/=_-]{32,256}$/

/**
 * Tells whether a value may be a writer's key: 32 to 256 characters of `A-Z a-z 0-9 + / = _ -`, the alphabets of base64 and base64url.
 *
 * @param value - What was given.
 * @returns `true` for text a key may be.
 *
 * @example A key as `openssl rand -base64 48` writes one, and one a line could not be searched for
 * ```typescript
 * isLinesKey('q9n0Yk2v+3bTt/8Zr1XcM5fJ7hWdLs4uKa6ePiGo0QxNjVyBwRzE2HmCtUgDlFS=') // true
 * isLinesKey('a key with a "quote" in its middle, long enough') // false
 * ```
 */
export function isLinesKey(value: unknown): value is string {
  return typeof value === 'string' && KEY.test(value)
}
