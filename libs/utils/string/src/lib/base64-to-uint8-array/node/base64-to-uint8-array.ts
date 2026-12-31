import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { urlSafeBase64ToBase64 } from '../../utils/url-safe-base64-to-base64'

/**
 * Converts a base64 encoded string to a Uint8Array.
 * Supports both standard and URL-safe base64 encoding, with or without padding.
 *
 * @param base64 - The base64 encoded string to convert
 * @returns The decoded Uint8Array
 * @throws {SyntaxError} When the input is not standard or URL-safe base64: whitespace, a character outside both alphabets, padding before the end, or a length no base64 text has
 *
 * @example Standard base64
 * ```typescript
 * const bytes = base64ToUint8Array('SGVsbG8=')
 * // => Uint8Array([72, 101, 108, 108, 111]) // 'Hello'
 * ```
 *
 * @example URL-safe base64 (without padding)
 * ```typescript
 * const bytes = base64ToUint8Array('SGVsbG8')
 * // => Uint8Array([72, 101, 108, 108, 111]) // 'Hello'
 * ```
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  // why: small Buffers can be views onto Node's shared slab pool, so copy into an exact-size array to match the browser build.
  return createUint8Array(Buffer.from(urlSafeBase64ToBase64(base64), 'base64'))
}
