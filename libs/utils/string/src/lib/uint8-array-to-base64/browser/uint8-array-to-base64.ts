import { btoa } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { base64ToUrlSafeBase64 } from '../../utils/base64-to-url-safe-base64'
import { bytesToBinaryString } from '../../utils/bytes-to-binary-string'

/**
 * Converts a Uint8Array to a base64 encoded string (browser implementation).
 * Supports optional URL-safe encoding and padding control.
 *
 * @param bytes - The Uint8Array to encode
 * @param urlSafe - Whether to use URL-safe base64 encoding (replaces + and / with - and _)
 * @param keepPadding - Whether URL-safe output keeps its trailing `=` padding; standard output always keeps it
 * @returns The base64 encoded string
 *
 * @example Standard base64
 * ```typescript
 * const bytes = new Uint8Array([72, 101, 108, 108, 111])
 * const encoded = uint8ArrayToBase64(bytes)
 * // => 'SGVsbG8='
 * ```
 *
 * @example URL-safe without padding
 * ```typescript
 * const bytes = new Uint8Array([72, 101, 108, 108, 111])
 * const token = uint8ArrayToBase64(bytes, true, false)
 * // => 'SGVsbG8'
 * ```
 */
export function uint8ArrayToBase64(bytes: Uint8Array, urlSafe = false, keepPadding = false): string {
  return base64ToUrlSafeBase64(btoa(bytesToBinaryString(bytes)), {
    urlSafe,
    keepPadding,
  })
}
