/* lint-disable workspace/lib-require-jsdoc-example */
import { canParse, createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

// note: The hosts that never leave the machine, as a parsed URL spells them; plain http to one of them crosses no network.
const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]']

/**
 * Tells whether a value is a label a person reads: 1 to 64 characters with no control character.
 *
 * @param value - Any value.
 * @returns `true` for a string of 1 to 64 characters with nothing below U+0020 and nothing from U+007F to U+009F.
 */
export function isPlainLabel(value: unknown): boolean {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) return false
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false
  }
  return true
}

/**
 * Parses a value as an absolute URL.
 *
 * @param value - Any value.
 * @returns The URL, or `null` for a value that is not a string or not an absolute URL.
 */
export function parsedUrl(value: unknown): URL | null {
  return typeof value === 'string' && canParse(value) ? createURL(value) : null
}

/**
 * Tells whether a URL is plain `http:` to a loopback host.
 *
 * @param url - A parsed URL.
 * @returns `true` for `http:` to `localhost`, `127.0.0.1` or `[::1]`.
 */
export function isLoopbackHttp(url: URL): boolean {
  return url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname)
}
