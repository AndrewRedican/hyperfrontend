import { createSyntaxError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/** Standard base64 with its padding, the only form the decoders accept once URL-safe input is converted. */
const BASE64 = /^[A-Za-z0-9+/]*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

/**
 * Converts standard or URL-safe base64 to standard base64 with its padding, and refuses
 * anything else, so the decoders of every platform accept and reject the same input.
 *
 * @param urlSafeBase64 - The standard or URL-safe base64 encoded string to convert
 * @returns The standard base64 encoded string with proper padding
 * @throws {SyntaxError} When the input is not standard or URL-safe base64: whitespace, a character outside both alphabets, padding before the end, or a length no base64 text has
 *
 * @example Without padding (common in JWT tokens)
 * ```typescript
 * const standard = urlSafeBase64ToBase64('SGVsbG8')
 * // => 'SGVsbG8='
 * ```
 *
 * @example With URL-safe characters
 * ```typescript
 * const standard = urlSafeBase64ToBase64('a-b_')
 * // => 'a+b/'
 * ```
 *
 * @example Input that is not base64
 * ```typescript
 * urlSafeBase64ToBase64('SGVs bG8=')
 * // throws SyntaxError: The string to be decoded is not valid base64.
 * ```
 */
export function urlSafeBase64ToBase64(urlSafeBase64: string): string {
  let normalizedBase64 = urlSafeBase64.replaceAll('-', '+').replaceAll('_', '/')
  const pad = normalizedBase64.length % 4
  if (pad) {
    normalizedBase64 = normalizedBase64.padEnd(normalizedBase64.length + (4 - pad), '=')
  }
  if (!BASE64.test(normalizedBase64)) {
    throw createSyntaxError('The string to be decoded is not valid base64.')
  }
  return normalizedBase64
}
