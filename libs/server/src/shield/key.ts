/**
 * Tells whether a value may be a service's key at its central shield: text of 32 to 256 characters.
 *
 * @param value - What was given.
 * @returns `true` for text a key may be.
 *
 * @example A key as `openssl rand -hex 32` writes one, and one past the longest
 * ```typescript
 * isShieldKey('k'.repeat(64)) // true
 * isShieldKey('k'.repeat(257)) // false
 * ```
 */
export function isShieldKey(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 32 && value.length <= 256
}
