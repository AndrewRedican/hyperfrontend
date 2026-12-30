/**
 * Safe factories for the URL built-ins, URL and URLSearchParams, captured at
 * load so later prototype pollution cannot reach them.
 *
 * @module @hyperfrontend/immutable-api-utils/built-in-copy/url
 */

const _URL = globalThis.URL
const _URLSearchParams = globalThis.URLSearchParams
const _Reflect = globalThis.Reflect
const _freeze = globalThis.Object.freeze

/**
 * (Safe copy) Creates a new URL using the captured URL constructor.
 * Use this instead of `new URL()`.
 *
 * @param url - The URL string to parse.
 * @param base - Optional base URL for relative URLs.
 * @returns A new URL instance.
 *
 * @example Creating URL instances
 * ```typescript
 * const absolute = createURL('https://example.com/path?query=1')
 * const relative = createURL('/api/users', 'https://example.com')
 * // => URL { href: 'https://example.com/api/users' }
 * ```
 */
export const createURL = (url: string | URL, base?: string | URL): URL => _Reflect.construct(_URL, [url, base]) as URL

/**
 * (Safe copy) Returns whether the provided string is a valid URL.
 * Use this instead of `URL.canParse()`.
 * Note: `undefined` where the runtime has no `URL.canParse` (Node.js before 18.17).
 *
 * @param url - The URL string to validate.
 * @param base - Optional base URL for relative URLs.
 * @returns True if the URL is valid, false otherwise.
 */
export const canParse = _URL.canParse

/**
 * (Safe copy) Creates an object URL for the given object.
 * Use this instead of `URL.createObjectURL()`.
 *
 * Note: This is a browser-only API. In Node.js environments, this will throw.
 */
export const createObjectURL: (typeof globalThis.URL)['createObjectURL'] =
  typeof _URL.createObjectURL === 'function'
    ? /*#__PURE__*/ _URL.createObjectURL.bind(_URL)
    : () => {
        throw new Error('URL.createObjectURL is not available in this environment')
      }

/**
 * (Safe copy) Revokes an object URL previously created with createObjectURL.
 * Use this instead of `URL.revokeObjectURL()`.
 *
 * Note: This is a browser-only API. In Node.js environments, this will throw.
 */
export const revokeObjectURL: (typeof globalThis.URL)['revokeObjectURL'] =
  typeof _URL.revokeObjectURL === 'function'
    ? /*#__PURE__*/ _URL.revokeObjectURL.bind(_URL)
    : () => {
        throw new Error('URL.revokeObjectURL is not available in this environment')
      }

/**
 * (Safe copy) Parses a URL string and returns a URL object, or null if invalid.
 * Use this instead of `URL.parse()`.
 * Note: `undefined` where the runtime has no `URL.parse` (Node.js before 22.1).
 *
 * @param url - The URL string to parse.
 * @param base - Optional base URL for relative URLs.
 * @returns A URL instance or null if parsing fails.
 */
export const parseURL = _URL.parse

/**
 * (Safe copy) Creates a new URLSearchParams using the captured URLSearchParams constructor.
 * Use this instead of `new URLSearchParams()`.
 *
 * @param init - Optional initialization value (string, object, or iterable).
 * @returns A new URLSearchParams instance.
 *
 * @example Creating URLSearchParams
 * ```typescript
 * const fromString = createURLSearchParams('page=1&limit=10')
 * const fromObject = createURLSearchParams({ page: '1', limit: '10' })
 * fromObject.get('page') // => '1'
 * ```
 */
export const createURLSearchParams = (
  init?: string | URLSearchParams | Record<string, string> | Iterable<[string, string]>
): URLSearchParams => _Reflect.construct(_URLSearchParams, [init]) as URLSearchParams

/**
 * (Safe copy) Namespace object containing all URL utilities.
 * Note: Importing this imports all methods in this namespace (no tree-shaking).
 */
export const URL = /*#__PURE__*/ _freeze({
  createURL,
  canParse,
  createObjectURL,
  revokeObjectURL,
  parseURL,
  createURLSearchParams,
} as const)
